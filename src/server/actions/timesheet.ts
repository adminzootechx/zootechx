'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { can, scopeFilter } from '@/lib/rbac';
import { requestContext, requirePermission } from '@/lib/session';
import { toDbDay } from '@/lib/attendance';
import type { ActionResult } from './billing';

/**
 * Timesheet: hours each person worked, logged by the hour.
 *
 * Everyone writes only their own entries. Only the Super Admin (the role with
 * no row scope) reads everyone's and may remove anyone's entry.
 */

const entrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  startHour: z.coerce.number().int().min(0).max(23),
  hours: z.coerce.number().min(0.25, 'At least a quarter of an hour').max(12, 'At most 12 hours at a time')
    .refine((h) => Number.isInteger(h * 4), 'Use quarter-hour steps'),
  projectId: z.string().optional(),
  description: z.string().trim().min(2, 'Say what you worked on').max(500),
});

export async function addTimesheetEntryAction(raw: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const parsed = entrySchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Check the highlighted fields.',
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }
    const user = await requirePermission('timesheet', 'create');
    const d = parsed.data;

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    if (d.date > today) return { ok: false, error: 'You cannot log time for a day that has not happened.' };
    if (d.startHour + d.hours > 24) return { ok: false, error: 'That runs past midnight. Split it into two entries.' };

    // A project only if this person can see it.
    let projectId: string | null = null;
    if (d.projectId) {
      if (!can(user, 'project', 'read')) return { ok: false, error: 'You cannot log time against projects.' };
      const project = await prisma.project.findFirst({
        where: { id: d.projectId, ...scopeFilter(user, 'project') },
        select: { id: true },
      });
      if (!project) return { ok: false, error: 'That project is not one of yours.' };
      projectId = project.id;
    }

    const entry = await prisma.timesheetEntry.create({
      data: {
        userId: user.id,
        projectId,
        date: toDbDay(d.date),
        startHour: d.startHour,
        hours: new Prisma.Decimal(d.hours),
        description: d.description,
      },
      select: { id: true },
    });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'timesheet.add', entity: 'timesheet', entityId: entry.id,
      summary: `Logged ${d.hours}h on ${d.date}`,
      ip, userAgent,
    });

    revalidatePath('/timesheet');
    return { ok: true, data: entry };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
  }
}

export async function deleteTimesheetEntryAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission('timesheet', 'delete');
    const entry = await prisma.timesheetEntry.findFirst({
      where: { id: String(id), ...scopeFilter(user, 'timesheet') },
      select: { id: true, userId: true, hours: true, date: true },
    });
    // Someone else's entry reads the same as a missing one.
    if (!entry) return { ok: false, error: 'That entry no longer exists.' };

    await prisma.timesheetEntry.delete({ where: { id: entry.id } });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'timesheet.delete', entity: 'timesheet', entityId: entry.id,
      summary: `Removed a ${entry.hours}h entry from ${entry.date.toISOString().slice(0, 10)}`,
      metadata: { ownerId: entry.userId },
      ip, userAgent,
    });

    revalidatePath('/timesheet');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
  }
}
