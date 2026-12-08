'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { requireAuth, requirePermission } from '@/lib/session';
import { PANEL_ROLES, moduleByKey, roleHasModule } from '@/lib/modules';
import { ROLE_LABELS } from '@/lib/rbac';
import { companyProfileSchema } from '@/lib/validators';
import { stateNameFromCode, isValidGstin } from '@/lib/billing/gst';
import type { ActionResult } from './billing';

/**
 * Company settings.
 *
 * These values are the defaults the 2-field invoice engine reads: state code
 * (place of supply), GST rate, SAC, prefix, terms and bank details.
 */
export async function updateCompanyProfileAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = companyProfileSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('settings', 'update');
    const d = parsed.data;

    if (d.gstin && !isValidGstin(d.gstin)) {
      return {
        ok: false,
        error: 'That GSTIN is not valid — check the format and checksum.',
        fieldErrors: { gstin: ['Invalid GSTIN'] },
      };
    }

    const stateName = stateNameFromCode(d.stateCode);
    if (!stateName) {
      return {
        ok: false,
        error: 'That is not a recognised GST state code.',
        fieldErrors: { stateCode: ['Unknown state code'] },
      };
    }

    await prisma.companyProfile.upsert({
      where: { id: 'default' },
      create: { id: 'default', ...d, gstin: d.gstin || null, website: d.website || null, stateName },
      update: { ...d, gstin: d.gstin || null, website: d.website || null, stateName },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'settings.update', entity: 'company', entityId: 'default',
      summary: 'Updated company profile and billing defaults',
      metadata: {
        stateCode: d.stateCode,
        gstRate: d.defaultGstRate,
        invoicePrefix: d.invoicePrefix,
        amountBasis: d.defaultAmountBasis,
      },
    });

    revalidatePath('/settings');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/**
 * Admin panel: switch a module on or off for one role. Super Admin only.
 * A switch can only remove access the role has by default, never add it.
 */
export async function setRoleModuleAction(
  role: string,
  moduleKey: string,
  enabled: boolean
): Promise<ActionResult> {
  try {
    const user = await requireAuth();
    if (user.role !== 'SUPER_ADMIN') {
      return { ok: false, error: 'Only a Super Admin can change module access.' };
    }
    const target = PANEL_ROLES.find((r) => r === role);
    const mod = moduleByKey(moduleKey);
    if (!target || !mod || typeof enabled !== 'boolean') {
      return { ok: false, error: 'Unknown role or module.' };
    }
    // Every module can be switched for every role: off takes away a default,
    // on adds the module's standard access as an extra.
    const byDefault = roleHasModule(target, mod);

    await prisma.$transaction(async (tx) => {
      await tx.roleModuleAccess.upsert({
        where: { role_module: { role: target, module: mod.key } },
        create: { role: target, module: mod.key, enabled },
        update: { enabled },
      });
      await audit({
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        action: 'settings.module_access',
        entity: 'settings',
        entityId: `${target}:${mod.key}`,
        summary: `${enabled ? 'Turned on' : 'Turned off'} ${mod.label} for ${ROLE_LABELS[target]}${byDefault ? '' : ' (extra access)'}`,
        metadata: { role: target, module: mod.key, enabled, byDefault },
      }, tx);
    });

    revalidatePath('/admin');
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not change module access.' };
  }
}
