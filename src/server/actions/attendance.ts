'use server';

import { revalidatePath } from 'next/cache';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { requireContextUser } from '@/lib/attendance-server';
import { todayInIndia } from '@/lib/todo';
import {
  APPLY_LEAVE_TYPES, MAX_LEAVE_DAYS, dayCount, dayLabel, fromDbDay, isDay, mayActOn, toDbDay,
  type LeaveTypeKey,
} from '@/lib/attendance';
import type { ActionResult } from './billing';

/**
 * Attendance and leave.
 *
 * Every action decides on the server whose record it is. Only an admin marks
 * attendance; staff see their own calendar and apply for leave.
 */

function fail<T = unknown>(err: unknown): ActionResult<T> {
  return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
}

function refresh() {
  revalidatePath('/attendance');
  revalidatePath('/leave');
}

/** Who the admin marks: active staff. Super Admins are not tracked. */
const MARKED_ROLES = { in: ['SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'] } satisfies Prisma.EnumRoleFilter;

/**
 * An admin marks one person present or absent for a day, or clears the mark.
 * Staff do not record their own attendance any more.
 */
export async function markAttendanceAction(input: {
  userId: string;
  day: string;
  status: 'PRESENT' | 'ABSENT' | 'CLEAR';
}): Promise<ActionResult> {
  try {
    const { user, ip, userAgent } = await requireContextUser('attendance', 'update');

    const day = String(input?.day ?? '');
    if (!isDay(day) || day > todayInIndia()) {
      return { ok: false, error: 'Choose a day that is not in the future.' };
    }
    const status = input?.status;
    if (status !== 'PRESENT' && status !== 'ABSENT' && status !== 'CLEAR') {
      return { ok: false, error: 'Mark them present or absent.' };
    }

    const owner = await prisma.user.findFirst({
      where: { id: String(input?.userId ?? ''), deletedAt: null, role: MARKED_ROLES },
      select: { id: true, name: true, role: true },
    });
    if (!owner) return { ok: false, error: 'That person is not on the team.' };
    if (!mayActOn(user, owner)) {
      return { ok: false, error: 'A Super admin has to mark this person.' };
    }

    const key = { userId_day: { userId: owner.id, day: toDbDay(day) } };
    const before = await prisma.attendance.findUnique({ where: key, select: { id: true, status: true } });
    if (status === 'CLEAR') {
      if (!before) return { ok: true };
      await prisma.attendance.delete({ where: key });
    } else {
      await prisma.attendance.upsert({
        where: key,
        create: { userId: owner.id, day: toDbDay(day), status, correctedById: user.id },
        update: { status, correctedById: user.id },
      });
    }

    const word = status === 'CLEAR' ? 'Cleared' : status === 'PRESENT' ? 'Marked present' : 'Marked absent';
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: status === 'CLEAR' ? 'attendance.clear' : 'attendance.mark',
      entity: 'attendance', entityId: `${owner.id}:${day}`,
      summary: `${word}: ${owner.name} on ${day}`,
      metadata: { before: before?.status ?? null, after: status === 'CLEAR' ? null : status },
      ip, userAgent,
    });

    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Marks everyone not yet marked for the day as present, skipping anyone on
 * approved leave. Nobody already marked is changed.
 */
export async function markRestPresentAction(day: string): Promise<ActionResult<{ count: number }>> {
  try {
    const { user, ip, userAgent } = await requireContextUser('attendance', 'update');
    day = String(day ?? '');
    if (!isDay(day) || day > todayInIndia()) {
      return { ok: false, error: 'Choose a day that is not in the future.' };
    }

    const people = await prisma.user.findMany({
      where: {
        deletedAt: null, status: 'ACTIVE', role: MARKED_ROLES,
        attendance: { none: { day: toDbDay(day) } },
        leaveRequests: { none: { status: 'APPROVED', fromDay: { lte: toDbDay(day) }, toDay: { gte: toDbDay(day) } } },
      },
      select: { id: true, role: true },
    });
    const allowed = people.filter((p) => mayActOn(user, p));
    const { count } = await prisma.attendance.createMany({
      data: allowed.map((p) => ({ userId: p.id, day: toDbDay(day), status: 'PRESENT' as const, correctedById: user.id })),
      skipDuplicates: true,
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'attendance.mark_rest',
      entity: 'attendance', entityId: day,
      summary: `Marked ${count} people present on ${day}`,
      metadata: { userIds: allowed.map((p) => p.id) },
      ip, userAgent,
    });

    refresh();
    return { ok: true, data: { count } };
  } catch (err) {
    return fail(err);
  }
}

export async function applyLeaveAction(input: {
  type: string;
  from: string;
  to: string;
  reason: string;
}): Promise<ActionResult> {
  try {
    const { user, ip, userAgent } = await requireContextUser('leave', 'create');
    if (user.role === 'SUPER_ADMIN') {
      return { ok: false, error: 'Admins approve leave; they do not apply for it.' };
    }

    if (!APPLY_LEAVE_TYPES.includes(input.type as LeaveTypeKey)) {
      return { ok: false, error: 'Choose a type of leave.' };
    }
    if (!isDay(input.from) || !isDay(input.to)) return { ok: false, error: 'Choose both dates.' };
    if (input.to < input.from) return { ok: false, error: 'The last day is before the first day.' };
    if (input.type === 'HALF_DAY' && input.to !== input.from) {
      return { ok: false, error: 'A half day covers a single day.' };
    }
    const days = dayCount(input.from, input.to);
    if (days > MAX_LEAVE_DAYS) {
      return { ok: false, error: `Apply for ${MAX_LEAVE_DAYS} days or fewer at a time.` };
    }
    if (Math.abs(dayCount(todayInIndia(), input.from)) > 366) {
      return { ok: false, error: 'Choose a date within a year of today.' };
    }
    const reason = String(input.reason ?? '').trim().slice(0, 500);
    if (!reason) return { ok: false, error: 'Give a reason.' };

    // Serializable, so two quick submissions cannot both pass the overlap check.
    const request = await prisma.$transaction(async (tx) => {
      const clash = await tx.leaveRequest.findFirst({
        where: {
          userId: user.id,
          status: { in: ['PENDING', 'APPROVED'] },
          fromDay: { lte: toDbDay(input.to) },
          toDay: { gte: toDbDay(input.from) },
        },
      });
      if (clash) {
        throw new Error(
          `You already have leave from ${dayLabel(fromDbDay(clash.fromDay))} to ${dayLabel(fromDbDay(clash.toDay))}.`
        );
      }
      return tx.leaveRequest.create({
        data: {
          userId: user.id,
          type: input.type as LeaveTypeKey,
          fromDay: toDbDay(input.from),
          toDay: toDbDay(input.to),
          reason,
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'leave.apply', entity: 'leave', entityId: request.id,
      summary: `Applied for ${days} day(s) of leave from ${input.from}`,
      ip, userAgent,
    });

    await notify({
      type: 'SYSTEM',
      title: 'Leave request',
      body: `${user.name} asked for ${days} day(s) from ${dayLabel(input.from)}.`,
      linkUrl: '/leave',
      roles: ['SUPER_ADMIN'],
    }).catch(() => undefined);

    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Withdraw your own request while nobody has decided it. */
export async function cancelLeaveAction(id: string): Promise<ActionResult> {
  try {
    const { user, ip, userAgent } = await requireContextUser('leave', 'create');
    const result = await prisma.leaveRequest.updateMany({
      where: { id: String(id), userId: user.id, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    if (result.count !== 1) return { ok: false, error: 'Only your own waiting request can be withdrawn.' };

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'leave.cancel', entity: 'leave', entityId: id,
      summary: 'Withdrew a leave request',
      ip, userAgent,
    });
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function decideLeaveAction(
  id: string,
  decision: 'APPROVED' | 'REJECTED',
  note?: string
): Promise<ActionResult> {
  try {
    const { user, ip, userAgent } = await requireContextUser('leave', 'approve');
    if (decision !== 'APPROVED' && decision !== 'REJECTED') {
      return { ok: false, error: 'Approve or reject it.' };
    }

    const request = await prisma.leaveRequest.findUnique({
      where: { id: String(id) },
      include: { user: { select: { id: true, name: true, role: true } } },
    });
    if (!request) return { ok: false, error: 'That request no longer exists.' };
    if (!mayActOn(user, request.user)) {
      return { ok: false, error: 'A Super admin has to decide this request.' };
    }

    const result = await prisma.leaveRequest.updateMany({
      where: { id: request.id, status: 'PENDING' },
      data: {
        status: decision,
        decidedById: user.id,
        decidedAt: new Date(),
        decisionNote: String(note ?? '').trim().slice(0, 300) || null,
      },
    });
    if (result.count !== 1) return { ok: false, error: 'This request has already been dealt with.' };

    const word = decision === 'APPROVED' ? 'approved' : 'rejected';
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: decision === 'APPROVED' ? 'leave.approve' : 'leave.reject',
      entity: 'leave', entityId: request.id,
      summary: `Leave for ${request.user.name} from ${fromDbDay(request.fromDay)} ${word}`,
      ip, userAgent,
    });

    await notify({
      type: 'SYSTEM',
      title: `Your leave was ${word}`,
      body: `${dayLabel(fromDbDay(request.fromDay))} to ${dayLabel(fromDbDay(request.toDay))}`,
      linkUrl: '/leave',
      alsoUserIds: [request.userId],
    }).catch(() => undefined);

    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
