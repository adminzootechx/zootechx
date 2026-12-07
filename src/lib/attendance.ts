/**
 * Attendance and leave rules. Pure, so the pages, the actions and the tests
 * share them.
 */
import type { Role } from '@prisma/client';

export const LEAVE_TYPES = {
  CASUAL: 'Casual leave',
  SICK: 'Sick leave',
  EARNED: 'Earned leave',
  UNPAID: 'Unpaid leave',
} as const;

export type LeaveTypeKey = keyof typeof LEAVE_TYPES;

export const MAX_LEAVE_DAYS = 90;

/** A calendar day, "2026-09-27", as stored in a DATE column. */
export const isDay = (v: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

export const toDbDay = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const fromDbDay = (value: Date) => value.toISOString().slice(0, 10);

/** Both ends included. */
export const dayCount = (from: string, to: string) =>
  Math.round((toDbDay(to).getTime() - toDbDay(from).getTime()) / 86_400_000) + 1;

/** An India wall-clock time on a given day, as an instant. */
export const indiaInstant = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`);

export const indiaTime = (value: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(value);

export function workedLabel(checkIn: Date, checkOut: Date | null): string {
  if (!checkOut) return '—';
  const minutes = Math.max(0, Math.round((checkOut.getTime() - checkIn.getTime()) / 60_000));
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} m`;
}

export function dayLabel(day: string, withWeekday = false): string {
  return toDbDay(day).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
    ...(withWeekday ? { weekday: 'short' as const } : {}),
  });
}

/**
 * May this admin decide, or correct, a record belonging to `owner`?
 *
 * The permission is checked separately. This is the ownership half: nobody
 * signs off their own record or a Super admin's, except a Super admin — who
 * would otherwise have no one to do it.
 */
export function mayActOn(
  actor: { id: string; role: Role },
  owner: { id: string; role: Role }
): boolean {
  if (actor.role === 'SUPER_ADMIN') return true;
  return actor.id !== owner.id && owner.role !== 'SUPER_ADMIN';
}
