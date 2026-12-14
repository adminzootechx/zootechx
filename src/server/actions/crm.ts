'use server';

import { revalidatePath } from 'next/cache';
import type { Currency, Prisma } from '@prisma/client';
import { clientChanges } from '@/lib/client-edit';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { requirePermission } from '@/lib/session';
import { can, scopeFilter } from '@/lib/rbac';
import { normaliseEmail, normalisePhoneDigits } from '@/lib/utils';
import {
  leadSchema, leadBaseSchema, leadNoteSchema, clientSchema, followUpSchema, taskSchema,
  projectSchema, projectEditSchema, milestoneSchema, progressLogSchema, expenseSchema,
} from '@/lib/validators';
import { planTeam, PROJECT_TEAM_ROLES } from '@/lib/project-edit';
import type { ActionResult } from './billing';

/** Leads, clients, follow-ups, projects, tasks, issues and expenses. */

function fail<T = unknown>(err: unknown): ActionResult<T> {
  return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
}

// ---------- Leads ----------

export async function createLeadAction(raw: unknown): Promise<ActionResult<{ id: string; duplicate?: string }>> {
  try {
    const parsed = leadSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('lead', 'create');
    const d = parsed.data;

    const dedupeEmail = normaliseEmail(d.email);
    const dedupePhone = normalisePhoneDigits(d.phone);

    // Warn on an existing lead with the same email or phone rather than
    // silently creating a second record for the same person.
    const existing = await prisma.lead.findFirst({
      where: {
        deletedAt: null,
        OR: [
          ...(dedupeEmail ? [{ dedupeEmail }] : []),
          ...(dedupePhone ? [{ dedupePhone }] : []),
        ],
      },
      select: { id: true, name: true, owner: { select: { name: true } } },
    });

    if (existing) {
      return {
        ok: false,
        error: `A lead for ${existing.name} already exists${existing.owner ? `, owned by ${existing.owner.name}` : ''}.`,
        data: { id: existing.id, duplicate: existing.id },
      };
    }

    const lead = await prisma.lead.create({
      data: {
        name: d.name, company: d.company,
        email: d.email || null, phone: d.phone || null,
        dedupeEmail, dedupePhone,
        source: d.source, sourceDetail: d.sourceDetail, status: d.status,
        estimatedValue: d.estimatedValue ? d.estimatedValue.replace(/[,\s]/g, '') : null,
        currency: d.currency as Currency, requirement: d.requirement,
        city: d.city, stateCode: d.stateCode,
        ownerId: d.ownerId || user.id,
        createdById: user.id,
        nextFollowUpAt: d.nextFollowUpAt ? new Date(d.nextFollowUpAt) : null,
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'lead.create', entity: 'lead', entityId: lead.id,
      summary: `Created lead ${lead.name}${lead.company ? ` (${lead.company})` : ''}`,
    });

    if (d.ownerId && d.ownerId !== user.id) {
      await notify({
        type: 'LEAD_ASSIGNED',
        title: 'New lead assigned to you',
        body: `${lead.name}${lead.company ? ` — ${lead.company}` : ''}`,
        linkUrl: `/leads/${lead.id}`,
        alsoUserIds: [d.ownerId],
      });
    }

    revalidatePath('/leads');
    return { ok: true, data: { id: lead.id } };
  } catch (err) {
    return fail(err);
  }
}

export async function updateLeadAction(id: string, raw: unknown): Promise<ActionResult> {
  try {
    const parsed = leadBaseSchema.partial().safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('lead', 'update');
    // Scoped: a salesperson can only change leads they own.
    const before = await prisma.lead.findFirst({
      where: { id: String(id), deletedAt: null, ...scopeFilter(user, 'lead') },
    });
    if (!before) return { ok: false, error: 'Lead not found.' };
    const d = parsed.data;
    if (d.ownerId !== undefined && d.ownerId !== before.ownerId && !can(user, 'lead', 'assign')) {
      return { ok: false, error: 'You cannot reassign this lead.' };
    }

    const lead = await prisma.lead.update({
      where: { id },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.company !== undefined ? { company: d.company } : {}),
        ...(d.email !== undefined ? { email: d.email || null, dedupeEmail: normaliseEmail(d.email) } : {}),
        ...(d.phone !== undefined ? { phone: d.phone || null, dedupePhone: normalisePhoneDigits(d.phone) } : {}),
        ...(d.status !== undefined ? { status: d.status } : {}),
        ...(d.source !== undefined ? { source: d.source } : {}),
        ...(d.ownerId !== undefined ? { ownerId: d.ownerId } : {}),
        ...(d.requirement !== undefined ? { requirement: d.requirement } : {}),
        ...(d.estimatedValue !== undefined
          ? { estimatedValue: d.estimatedValue ? d.estimatedValue.replace(/[,\s]/g, '') : null }
          : {}),
        ...(d.nextFollowUpAt !== undefined
          ? { nextFollowUpAt: d.nextFollowUpAt ? new Date(d.nextFollowUpAt) : null }
          : {}),
      },
    });

    if (d.status && d.status !== before.status) {
      await prisma.activity.create({
        data: {
          leadId: id, actorId: user.id, type: 'status_change',
          body: `Status changed from ${before.status} to ${d.status}`,
        },
      });
    }

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'lead.update', entity: 'lead', entityId: id,
      summary: `Updated lead ${lead.name}`,
      metadata: { statusFrom: before.status, statusTo: lead.status },
    });

    revalidatePath('/leads');
    revalidatePath(`/leads/${id}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Add a note to a lead's timeline.
 *
 * Gated on `lead:comment`, not `lead:update`: Marketing needs to leave a
 * demo link or a campaign note on a lead without being able to rename it,
 * change its status or reassign it. The scope filter still applies, so Sales
 * can only annotate leads they own.
 */
export async function addLeadNoteAction(leadId: string, raw: unknown): Promise<ActionResult> {
  try {
    const parsed = leadNoteSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('lead', 'comment');

    const lead = await prisma.lead.findFirst({
      where: { id: leadId, deletedAt: null, ...scopeFilter(user, 'lead') },
      select: { id: true, name: true },
    });
    if (!lead) return { ok: false, error: 'Lead not found.' };

    await prisma.activity.create({
      data: { leadId: lead.id, actorId: user.id, type: 'note', body: parsed.data.body },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'lead.note', entity: 'lead', entityId: lead.id,
      summary: `Added a note to lead ${lead.name}`,
    });

    revalidatePath(`/leads/${lead.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Convert a won lead into a client record, carrying its details across. */
export async function convertLeadAction(id: string): Promise<ActionResult<{ clientId: string }>> {
  try {
    const user = await requirePermission('client', 'create');
    const lead = await prisma.lead.findFirst({
      where: { id: String(id), deletedAt: null, ...scopeFilter(user, 'lead') },
    });
    if (!lead) return { ok: false, error: 'Lead not found.' };

    if (lead.convertedClientId) {
      return { ok: false, error: 'This lead has already been converted.' };
    }

    const { stateNameFromCode } = await import('@/lib/billing/gst');

    const client = await prisma.$transaction(async (tx) => {
      const created = await tx.client.create({
        data: {
          name: lead.company || lead.name,
          email: lead.email ?? '',
          phone: lead.phone,
          city: lead.city,
          stateCode: lead.stateCode,
          // A lead carries only the code; invoices read place of supply from
          // the name. Without this a converted lead is billed with none.
          stateName: stateNameFromCode(lead.stateCode),
          // A client is billed in INR or USD only.
          currency: lead.currency === 'USD' ? 'USD' : 'INR',
          accountManagerId: lead.ownerId,
          notes: lead.requirement,
        },
      });

      await tx.lead.update({
        where: { id },
        data: { status: 'WON', convertedClientId: created.id, convertedAt: new Date() },
      });

      await audit(
        {
          actorId: user.id, actorEmail: user.email, actorRole: user.role,
          action: 'lead.convert', entity: 'lead', entityId: id,
          summary: `Converted lead ${lead.name} into client ${created.name}`,
          metadata: { clientId: created.id },
        },
        tx
      );

      return created;
    });

    revalidatePath('/leads');
    revalidatePath('/clients');
    return { ok: true, data: { clientId: client.id } };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteLeadAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission('lead', 'delete');
    // Soft delete — leads carry history worth keeping.
    const lead = await prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'lead.delete', entity: 'lead', entityId: id,
      summary: `Deleted lead ${lead.name}`,
    });

    revalidatePath('/leads');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------- Clients ----------

export async function createClientAction(raw: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const parsed = clientSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('client', 'create');
    const d = parsed.data;
    const { stateNameFromCode } = await import('@/lib/billing/gst');

    const client = await prisma.client.create({
      data: {
        ...d,
        gstin: d.gstin || null,
        website: d.website || null,
        stateName: stateNameFromCode(d.stateCode),
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'client.create', entity: 'client', entityId: client.id,
      summary: `Created client ${client.name}`,
    });

    revalidatePath('/clients');
    return { ok: true, data: { id: client.id } };
  } catch (err) {
    return fail(err);
  }
}

export async function updateClientAction(id: string, raw: unknown): Promise<ActionResult> {
  try {
    // A currency the form cannot offer (set before INR/USD became the only
    // choices) is left alone rather than rejected when it is not changed.
    const input = { ...(raw as Record<string, unknown>) };
    if (input.currency !== 'INR' && input.currency !== 'USD') delete input.currency;
    const parsed = clientSchema.partial().safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('client', 'update');

    const client = await prisma.client.findFirst({
      where: { id: String(id), deletedAt: null },
      select: { id: true, name: true },
    });
    if (!client) return { ok: false, error: 'That client no longer exists.' };

    // Invoices keep their own copy of these details, so nothing already
    // raised changes.
    await prisma.client.update({
      where: { id: client.id },
      data: clientChanges(parsed.data) as Prisma.ClientUncheckedUpdateInput,
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'client.update', entity: 'client', entityId: client.id,
      summary: `Updated details for client ${client.name}`,
    });

    revalidatePath('/clients');
    revalidatePath(`/clients/${id}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------- Follow-ups ----------

export async function createFollowUpAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = followUpSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('followup', 'create');
    const d = parsed.data;

    const followUp = await prisma.followUp.create({
      data: {
        leadId: d.leadId || null,
        clientId: d.clientId || null,
        channel: d.channel,
        subject: d.subject,
        notes: d.notes,
        dueAt: new Date(d.dueAt),
        assigneeId: d.assigneeId || user.id,
      },
    });

    if (d.leadId) {
      await prisma.lead.update({
        where: { id: d.leadId },
        data: { nextFollowUpAt: followUp.dueAt },
      });
    }

    revalidatePath('/follow-ups');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function completeFollowUpAction(
  id: string,
  outcome: string
): Promise<ActionResult> {
  try {
    const user = await requirePermission('followup', 'update');
    const mine = await prisma.followUp.findFirst({
      where: { id: String(id), ...scopeFilter(user, 'followup') },
      select: { id: true },
    });
    if (!mine) return { ok: false, error: 'Follow-up not found.' };
    const followUp = await prisma.followUp.update({
      where: { id: mine.id },
      data: { status: 'DONE', completedAt: new Date(), outcome },
    });

    if (followUp.leadId) {
      await prisma.lead.update({
        where: { id: followUp.leadId },
        data: { lastContactedAt: new Date(), nextFollowUpAt: null },
      });
      await prisma.activity.create({
        data: {
          leadId: followUp.leadId, actorId: user.id, type: 'follow_up',
          body: `${followUp.channel}: ${followUp.subject} — ${outcome}`,
        },
      });
    }

    revalidatePath('/follow-ups');
    revalidatePath('/dashboard');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------- Projects & delivery ----------

/**
 * Pick a project code that is actually free.
 *
 * Counting rows and adding one is not enough: seeded and hand-entered codes
 * (GRN-D2C, MER-DATA) do not follow the sequence, so the count can land on a
 * number already taken and the unique constraint would surface to the user as
 * a raw Prisma error.
 */
async function nextProjectCode(): Promise<string> {
  const count = await prisma.project.count();
  for (let n = count + 1; n < count + 1000; n += 1) {
    const code = `PRJ-${String(n).padStart(4, '0')}`;
    const taken = await prisma.project.findUnique({ where: { code }, select: { id: true } });
    if (!taken) return code;
  }
  return `PRJ-${Date.now()}`;
}

export async function createProjectAction(
  raw: unknown
): Promise<ActionResult<{ id: string; code: string; milestonesCopied: number }>> {
  try {
    const parsed = projectSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('project', 'create');
    const d = parsed.data;

    const client = await prisma.client.findFirst({
      where: { id: d.clientId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!client) {
      return {
        ok: false,
        error: 'Check the highlighted fields.',
        fieldErrors: { clientId: ['That client no longer exists.'] },
      };
    }

    /**
     * A proposal may only start delivery for the client who signed it.
     * The id arrives in a request body, so without this check any proposal
     * could be attached to any client's project — and its payment milestones
     * copied across with it.
     */
    const sow = d.sowId
      ? await prisma.sow.findUnique({
          where: { id: d.sowId },
          select: {
            id: true, clientId: true, number: true,
            milestones: { orderBy: { position: 'asc' } },
          },
        })
      : null;

    if (d.sowId && !sow) {
      return {
        ok: false,
        error: 'Check the highlighted fields.',
        fieldErrors: { sowId: ['That proposal no longer exists.'] },
      };
    }
    if (sow && sow.clientId !== d.clientId) {
      return {
        ok: false,
        error: 'Check the highlighted fields.',
        fieldErrors: { sowId: [`That proposal belongs to a different client.`] },
      };
    }

    let code = d.code?.trim() || '';
    if (code) {
      const taken = await prisma.project.findUnique({ where: { code }, select: { id: true } });
      if (taken) {
        return {
          ok: false,
          error: 'Check the highlighted fields.',
          fieldErrors: { code: ['Another project already uses this code.'] },
        };
      }
    } else {
      code = await nextProjectCode();
    }

    // The signed payment schedule becomes the delivery schedule. Progress is
    // derived from milestone completion, so a project created with none would
    // sit at 0% no matter how much work was finished.
    const copied = sow?.milestones ?? [];

    const project = await prisma.project.create({
      data: {
        code,
        name: d.name,
        description: d.description,
        clientId: d.clientId,
        sowId: sow?.id ?? null,
        status: d.status,
        priority: d.priority,
        leadDevId: d.leadDevId || null,
        startDate: d.startDate ? new Date(d.startDate) : null,
        targetEndDate: d.targetEndDate ? new Date(d.targetEndDate) : null,
        budgetHours: d.budgetHours ? d.budgetHours.replace(/[,\s]/g, '') : null,
        members: d.leadDevId ? { create: [{ userId: d.leadDevId, roleLabel: 'Tech Lead' }] } : undefined,
        milestones: copied.length
          ? {
              create: copied.map((m, i) => ({
                title: m.title,
                description: m.description,
                dueDate: m.dueDate,
                position: m.position ?? i,
                billableAmount: m.amount,
              })),
            }
          : undefined,
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'project.create', entity: 'project', entityId: project.id,
      summary: sow
        ? `Created project ${project.code} — ${project.name}, from proposal ${sow.number}`
        : `Created project ${project.code} — ${project.name}`,
    });

    revalidatePath('/projects');
    if (sow) revalidatePath(`/sows/${sow.id}`);

    return { ok: true, data: { id: project.id, code: project.code, milestonesCopied: copied.length } };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Update a milestone and recompute the project's progress percentage.
 * Progress is derived, never entered by hand, so the client portal can't drift
 * from the actual milestone state.
 */
export async function updateProjectAction(id: string, raw: unknown): Promise<ActionResult> {
  try {
    const parsed = projectEditSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    // Same people who may create a project: not everyone who may update one.
    const user = await requirePermission('project', 'create');
    const d = parsed.data;

    const project = await prisma.project.findFirst({
      where: { id: String(id) },
      select: {
        id: true, code: true, leadDevId: true,
        members: { select: { userId: true, roleLabel: true } },
      },
    });
    if (!project) return { ok: false, error: 'That project no longer exists.' };

    const leadDevId = d.leadDevId || null;
    const team = planTeam(project.members, d.memberIds, leadDevId);

    // Anyone being added, or newly made lead, must be active delivery staff.
    // People already on the project stay valid whatever their role is now.
    const incoming = team.add.map((m) => m.userId);
    if (incoming.length) {
      const eligible = await prisma.user.count({
        where: {
          id: { in: incoming }, role: { in: PROJECT_TEAM_ROLES },
          status: 'ACTIVE', deletedAt: null,
        },
      });
      if (eligible !== incoming.length) {
        return { ok: false, error: 'Someone on that list cannot be added to a project.' };
      }
    }

    await prisma.$transaction([
      prisma.project.update({
        where: { id: project.id },
        data: {
          name: d.name,
          description: d.description?.trim() || null,
          status: d.status,
          priority: d.priority,
          leadDevId,
          startDate: d.startDate ? new Date(d.startDate) : null,
          targetEndDate: d.targetEndDate ? new Date(d.targetEndDate) : null,
          budgetHours: d.budgetHours.trim() || null,
        },
      }),
      prisma.projectMember.deleteMany({
        where: { projectId: project.id, userId: { in: team.remove } },
      }),
      prisma.projectMember.createMany({
        data: team.add.map((m) => ({ ...m, projectId: project.id })),
      }),
      ...team.relabel.map((m) =>
        prisma.projectMember.updateMany({
          where: { projectId: project.id, userId: m.userId },
          data: { roleLabel: m.roleLabel },
        })
      ),
    ]);

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'project.update', entity: 'project', entityId: project.id,
      summary: `Edited ${project.code} — ${d.name}`,
      metadata: { added: incoming, removed: team.remove },
    });

    revalidatePath('/projects');
    revalidatePath(`/projects/${project.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Replace a project's team from the Team card. The lead developer always
 * stays on; only people who could be put on a project may be added.
 */
export async function setProjectMembersAction(id: string, memberIds: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission('project', 'create');
    if (!Array.isArray(memberIds) || memberIds.length > 100 || memberIds.some((m) => typeof m !== 'string')) {
      return { ok: false, error: 'That team list is not valid.' };
    }

    const project = await prisma.project.findFirst({
      where: { id: String(id) },
      select: { id: true, code: true, leadDevId: true, members: { select: { userId: true, roleLabel: true } } },
    });
    if (!project) return { ok: false, error: 'That project no longer exists.' };

    const team = planTeam(project.members, memberIds as string[], project.leadDevId);
    const incoming = team.add.map((m) => m.userId);
    if (incoming.length) {
      const eligible = await prisma.user.count({
        where: { id: { in: incoming }, role: { in: PROJECT_TEAM_ROLES }, status: 'ACTIVE', deletedAt: null },
      });
      if (eligible !== incoming.length) {
        return { ok: false, error: 'Someone on that list cannot be added to a project.' };
      }
    }

    await prisma.$transaction([
      prisma.projectMember.deleteMany({ where: { projectId: project.id, userId: { in: team.remove } } }),
      prisma.projectMember.createMany({ data: team.add.map((m) => ({ ...m, projectId: project.id })) }),
    ]);

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'project.team', entity: 'project', entityId: project.id,
      summary: `Changed the team on ${project.code}`,
      metadata: { added: incoming, removed: team.remove },
    });

    revalidatePath('/projects');
    revalidatePath(`/projects/${project.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function addMilestoneAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = milestoneSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0].message, fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('milestone', 'create');
    const d = parsed.data;

    const project = await prisma.project.findFirst({
      where: { id: d.projectId },
      select: { id: true, code: true, milestones: { select: { status: true, position: true } } },
    });
    if (!project) return { ok: false, error: 'That project no longer exists.' };

    const milestone = await prisma.milestone.create({
      data: {
        projectId: project.id,
        title: d.title,
        dueDate: d.dueDate ? new Date(d.dueDate) : null,
        clientVisible: d.clientVisible,
        position: project.milestones.reduce((max, m) => Math.max(max, m.position), -1) + 1,
      },
    });

    // Progress is the share of milestones finished, so a new one lowers it.
    const done = project.milestones.filter((m) => m.status === 'COMPLETED' || m.status === 'APPROVED').length;
    await prisma.project.update({
      where: { id: project.id },
      data: { progressPct: Math.round((done / (project.milestones.length + 1)) * 100) },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'milestone.create', entity: 'milestone', entityId: milestone.id,
      summary: `Added milestone "${d.title}" to ${project.code}`,
    });

    revalidatePath(`/projects/${project.id}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Recalculate a project's progress from its milestones. */
async function refreshProgress(projectId: string): Promise<number> {
  const all = await prisma.milestone.findMany({ where: { projectId }, select: { status: true } });
  const done = all.filter((m) => m.status === 'COMPLETED' || m.status === 'APPROVED').length;
  const progressPct = all.length > 0 ? Math.round((done / all.length) * 100) : 0;
  await prisma.project.update({ where: { id: projectId }, data: { progressPct } });
  return progressPct;
}

/** Rename a milestone, or change its due date or visibility. */
export async function editMilestoneAction(id: string, raw: unknown): Promise<ActionResult> {
  try {
    const parsed = milestoneSchema.omit({ projectId: true }).safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0].message, fieldErrors: parsed.error.flatten().fieldErrors };
    }
    const user = await requirePermission('milestone', 'create');
    const d = parsed.data;

    const before = await prisma.milestone.findFirst({
      where: { id: String(id), project: scopeFilter(user, 'project') },
      select: { id: true, title: true, projectId: true },
    });
    if (!before) return { ok: false, error: 'Milestone not found.' };

    await prisma.milestone.update({
      where: { id: before.id },
      data: { title: d.title, dueDate: d.dueDate ? new Date(d.dueDate) : null, clientVisible: d.clientVisible },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'milestone.edit', entity: 'milestone', entityId: before.id,
      summary: before.title === d.title
        ? `Edited milestone "${d.title}"`
        : `Renamed milestone "${before.title}" to "${d.title}"`,
    });

    revalidatePath(`/projects/${before.projectId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Remove a milestone; project progress is recalculated without it. */
export async function deleteMilestoneAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission('milestone', 'create');
    const milestone = await prisma.milestone.findFirst({
      where: { id: String(id), project: scopeFilter(user, 'project') },
      select: { id: true, title: true, projectId: true },
    });
    if (!milestone) return { ok: false, error: 'Milestone not found.' };

    await prisma.milestone.delete({ where: { id: milestone.id } });
    const progressPct = await refreshProgress(milestone.projectId);

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'milestone.delete', entity: 'milestone', entityId: milestone.id,
      summary: `Removed milestone "${milestone.title}" (project now ${progressPct}%)`,
    });

    revalidatePath(`/projects/${milestone.projectId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function updateMilestoneAction(
  id: string,
  status: 'PENDING' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED' | 'APPROVED'
): Promise<ActionResult> {
  try {
    const user = await requirePermission('milestone', 'update');
    // Only on a project the person can see: a developer must be on its team.
    const allowed = await prisma.milestone.findFirst({
      where: { id: String(id), project: scopeFilter(user, 'project') },
      select: { id: true },
    });
    if (!allowed) return { ok: false, error: 'Milestone not found.' };

    const milestone = await prisma.milestone.update({
      where: { id: allowed.id },
      data: {
        status,
        completedAt: status === 'COMPLETED' || status === 'APPROVED' ? new Date() : null,
        approvedAt: status === 'APPROVED' ? new Date() : null,
      },
      include: { project: { select: { id: true, name: true, clientId: true } } },
    });

    const all = await prisma.milestone.findMany({
      where: { projectId: milestone.projectId },
      select: { status: true },
    });
    const done = all.filter((m) => m.status === 'COMPLETED' || m.status === 'APPROVED').length;
    const progressPct = all.length > 0 ? Math.round((done / all.length) * 100) : 0;

    await prisma.project.update({
      where: { id: milestone.projectId },
      data: { progressPct },
    });

    if (status === 'COMPLETED') {
      await notify({
        type: 'MILESTONE_COMPLETED',
        title: `Milestone complete — ${milestone.title}`,
        body: `${milestone.project.name} is now ${progressPct}% complete.`,
        linkUrl: `/projects/${milestone.projectId}`,
        roles: ['SUPER_ADMIN'],
      });
    }

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'milestone.update', entity: 'milestone', entityId: id,
      summary: `${milestone.title} → ${status} (project now ${progressPct}%)`,
    });

    revalidatePath(`/projects/${milestone.projectId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function createProgressLogAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = progressLogSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('progresslog', 'create');
    const d = parsed.data;
    let projectId: string | null = null;
    if (d.projectId) {
      const project = await prisma.project.findFirst({
        where: { id: d.projectId, ...scopeFilter(user, 'project') },
        select: { id: true },
      });
      if (!project) return { ok: false, error: 'You are not on that project.' };
      projectId = project.id;
    }
    const logDate = new Date(d.logDate);
    logDate.setHours(0, 0, 0, 0);

    const create = {
      projectId, authorId: user.id, logDate,
      hoursSpent: d.hoursSpent ?? 0, summary: d.summary,
      blockers: d.blockers, nextSteps: d.nextSteps,
      // The client portal is gone, so a log is never shared with a client.
      clientVisible: false,
    };
    const update = { summary: d.summary, blockers: d.blockers, nextSteps: d.nextSteps };

    // One log per person per project per day — upsert rather than reject.
    if (projectId) {
      await prisma.progressLog.upsert({
        where: { projectId_authorId_logDate: { projectId, authorId: user.id, logDate } },
        create,
        update,
      });
    } else {
      // The unique key treats empty projects as all different, so the day's
      // "no project" entry has to be looked up by hand.
      const existing = await prisma.progressLog.findFirst({
        where: { projectId: null, authorId: user.id, logDate },
        select: { id: true },
      });
      if (existing) await prisma.progressLog.update({ where: { id: existing.id }, data: update });
      else await prisma.progressLog.create({ data: create });
    }

    revalidatePath('/progress-logs');
    revalidatePath('/dashboard');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------- Tasks ----------

export async function createTaskAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = taskSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('task', 'create');
    const d = parsed.data;

    const task = await prisma.task.create({
      data: {
        title: d.title, description: d.description,
        status: d.status, priority: d.priority,
        assigneeId: d.assigneeId || null,
        projectId: d.projectId || null,
        department: d.department,
        dueDate: d.dueDate ? new Date(d.dueDate) : null,
        createdById: user.id,
      },
    });

    if (d.assigneeId && d.assigneeId !== user.id) {
      await notify({
        type: 'TASK_ASSIGNED',
        title: `Task assigned: ${task.title}`,
        linkUrl: '/tasks',
        alsoUserIds: [d.assigneeId],
      });
    }

    revalidatePath('/tasks');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function updateTaskStatusAction(
  id: string,
  status: 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'REVIEW' | 'DONE' | 'CANCELLED'
): Promise<ActionResult> {
  try {
    const user = await requirePermission('task', 'update');
    // task:update is held org-wide by every staff role, so on its own it would
    // let anyone change anyone's task by id. Only an admin moves other
    // people's; everyone else, the tasks assigned to them.
    const { count } = await prisma.task.updateMany({
      where: { id, ...(can(user, 'task', 'assign') ? {} : { assigneeId: user.id }) },
      data: { status, completedAt: status === 'DONE' ? new Date() : null },
    });
    if (count === 0) return { ok: false, error: 'That task no longer exists.' };
    revalidatePath('/tasks');
    revalidatePath('/dashboard');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------- Expenses ----------

export async function createExpenseAction(raw: unknown): Promise<ActionResult> {
  try {
    const parsed = expenseSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('expense', 'create');
    const d = parsed.data;

    await prisma.expense.create({
      data: {
        title: d.title, category: d.category,
        amount: d.amount.replace(/[,\s]/g, ''),
        gstAmount: d.gstAmount ? d.gstAmount.replace(/[,\s]/g, '') : '0',
        itcEligible: d.itcEligible, vendor: d.vendor,
        currency: d.currency,
        expenseDate: new Date(d.expenseDate),
        clientId: d.clientId || null,
        projectId: d.projectId || null,
        notes: d.notes,
        ownerId: user.id,
      },
    });

    revalidatePath('/expenses');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function approveExpenseAction(id: string, approve: boolean): Promise<ActionResult> {
  try {
    const user = await requirePermission('expense', 'approve');
    const expense = await prisma.expense.update({
      where: { id },
      data: {
        status: approve ? 'APPROVED' : 'REJECTED',
        approverId: user.id,
        approvedAt: approve ? new Date() : null,
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: approve ? 'expense.approve' : 'expense.reject',
      entity: 'expense', entityId: id,
      summary: `${approve ? 'Approved' : 'Rejected'} expense: ${expense.title}`,
    });

    revalidatePath('/expenses');
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
