'use server';

import { revalidatePath } from 'next/cache';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { requireContextUser, staffOnly } from '@/lib/attendance-server';
import { todayInIndia } from '@/lib/todo';
import {
  LEAVE_TYPES, MAX_LEAVE_DAYS, dayCount, dayLabel, fromDbDay, indiaInstant, isDay, mayActOn, toDbDay,
  type LeaveTypeKey,
} from '@/lib/attendance';
import type { ActionResult } from './billing';

/**
 * Attendance and leave.
 *
 * Every action decides on the server whose record it is. Staff act only on
 * their own; the day and the check-in time always come from the server clock.
 */

function fail<T = unknown>(err: unknown): ActionResult<T> {
  return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
}

function refresh() {
  revalidatePath('/attendance');
  revalidatePath('/leave');
}

export async function checkInAction(): Promise<ActionResult> {
  try {
    const { user } = await requireContextUser('attendance', 'create');
    const now = new Date();
    try {
      await prisma.attendance.create({
        data: { userId: user.id, day: toDbDay(todayInIndia()), checkInAt: now },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return { ok: false, error: 'You have already checked in today.' };
      }
      throw err;
    }
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function checkOutAction(): Promise<ActionResult> {
  try {
    const { user } = await requireContextUser('attendance', 'create');
    const result = await prisma.attendance.updateMany({
      where: { userId: user.id, day: toDbDay(todayInIndia()), checkOutAt: null },
      data: { checkOutAt: new Date() },
    });
    if (result.count !== 1) {
      return { ok: false, error: 'There is no open check-in for today.' };
    }
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** An admin adds a missed day, or fixes a wrong one. */
export async function correctAttendanceAction(input: {
  userId: string;
  day: string;
  checkIn: string;
  checkOut?: string;
  note: string;
}): Promise<ActionResult> {
  try {
    const { user, ip, userAgent } = await requireContextUser('attendance', 'update');

    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!isDay(input.day) || input.day > todayInIndia()) {
      return { ok: false, error: 'Choose a day that is not in the future.' };
    }
    if (!time.test(input.checkIn) || (input.checkOut && !time.test(input.checkOut))) {
      return { ok: false, error: 'Enter times as HH:MM.' };
    }
    if (input.checkOut && input.checkOut <= input.checkIn) {
      return { ok: false, error: 'Check out has to be after check in.' };
    }
    const note = String(input.note ?? '').trim().slice(0, 300);
    if (!note) return { ok: false, error: 'Say why you are changing it.' };

    const owner = await prisma.user.findFirst({
      where: { id: input.userId, deletedAt: null, role: staffOnly },
      select: { id: true, name: true, role: true },
    });
    if (!owner) return { ok: false, error: 'That person is not on the team.' };
    if (!mayActOn(user, owner)) {
      return { ok: false, error: 'A Super admin has to change this entry.' };
    }

    const data = {
      checkInAt: indiaInstant(input.day, input.checkIn),
      checkOutAt: input.checkOut ? indiaInstant(input.day, input.checkOut) : null,
      note,
      correctedById: user.id,
    };
    const key = { userId_day: { userId: owner.id, day: toDbDay(input.day) } };
    const before = await prisma.attendance.findUnique({ where: key });
    const saved = await prisma.attendance.upsert({
      where: key,
      create: { userId: owner.id, day: toDbDay(input.day), ...data },
      update: data,
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: before ? 'attendance.correct' : 'attendance.add',
      entity: 'attendance', entityId: saved.id,
      summary: `${before ? 'Corrected' : 'Added'} attendance for ${owner.name} on ${input.day}`,
      metadata: {
        before: before
          ? { checkInAt: before.checkInAt.toISOString(), checkOutAt: before.checkOutAt?.toISOString() ?? null }
          : null,
        checkIn: input.checkIn,
        checkOut: input.checkOut ?? null,
        note,
      },
      ip, userAgent,
    });

    refresh();
    return { ok: true };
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

    if (!Object.hasOwn(LEAVE_TYPES, input.type)) return { ok: false, error: 'Choose a type of leave.' };
    if (!isDay(input.from) || !isDay(input.to)) return { ok: false, error: 'Choose both dates.' };
    if (input.to < input.from) return { ok: false, error: 'The last day is before the first day.' };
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
