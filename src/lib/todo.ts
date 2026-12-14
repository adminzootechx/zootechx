import type { Action, Resource } from '@/lib/rbac';

/**
 * To-do lists, stored as Tasks tagged with a list in `department`.
 *
 * There is one combined list for everybody (it replaced the separate Sales and
 * Software lists and the old My tasks page) and the Marketing calendar.
 * Every task that is not on the Marketing calendar belongs to the combined
 * list, whatever older tag it carries ("sales", "dev", none), so nothing
 * written before the merge goes missing.
 */
export const TODO_TEAMS = {
  general: { label: 'To-do', department: 'general', permission: ['task', 'read'], view: 'list', href: '/tasks' },
  marketing: { label: 'Marketing', department: 'marketing', permission: ['campaign', 'read'], view: 'calendar', href: '/todo/marketing' },
} as const satisfies Record<string, {
  label: string; department: string; permission: readonly [Resource, Action]; view: 'list' | 'calendar'; href: string;
}>;

export type TodoTeam = keyof typeof TODO_TEAMS;

export function isTodoTeam(value: string): value is TodoTeam {
  return Object.hasOwn(TODO_TEAMS, value);
}

/** Which list a stored department tag belongs to. */
export function teamForDepartment(department: string | null): TodoTeam {
  return department === TODO_TEAMS.marketing.department ? 'marketing' : 'general';
}

/**
 * A to-do's date is a calendar day, not an instant.
 *
 * Stored at 12:00 UTC: that instant falls on the same calendar day everywhere
 * from UTC−11 to UTC+11, so "the 27th" never slips to the 26th for someone whose
 * browser sits west of the server. Read back with the UTC date, never the local
 * one, for the same reason.
 */
export function dayToDate(day: string): Date {
  return new Date(`${day}T12:00:00.000Z`);
}

export function dateToDay(value: Date | string): string {
  return new Date(value).toISOString().slice(0, 10);
}

/** Today as a calendar day in India, where the people using this are. */
export function todayInIndia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

/**
 * "2026-09" style month; anything else falls back to the current month.
 *
 * Bounded to 2000–2099 as well as shaped like a month. December 9999's grid
 * pads into January 10000, which JavaScript writes as "+010000-01" and the
 * database cannot read; and Date.UTC maps years 0–99 onto 1900–1999, so
 * "0050-06" would quietly draw 1950. A business calendar needs neither.
 */
export function parseMonth(value: string | undefined): string {
  const ok = value && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
  return ok ? value : todayInIndia().slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

/**
 * Every day shown on the month's grid, Monday first, padded with the tail of
 * the previous month and the head of the next to whole weeks — 35 or 42 days.
 */
export function monthGrid(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Math.ceil((lead + days) / 7) * 7;
  return Array.from({ length: cells }, (_, i) =>
    new Date(Date.UTC(y, m - 1, 1 - lead + i)).toISOString().slice(0, 10));
}

/** The Monday of the week a day falls in. */
export function weekStart(day: string): string {
  return shiftDay(day, -((dayToDate(day).getUTCDay() + 6) % 7));
}

/** The Monday to show in week view; anything unreadable falls back to this week. */
export function parseWeek(value: string | undefined): string {
  const ok = value && /^20\d{2}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(dayToDate(value).getTime()) && dateToDay(dayToDate(value)) === value;
  return weekStart(ok ? value : todayInIndia());
}

export function weekGrid(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
}

/** "14 – 20 Dec 2026", or "28 Dec – 3 Jan 2027" across a month end. */
export function weekLabel(monday: string): string {
  const sunday = shiftDay(monday, 6);
  const part = (day: string, opts: Intl.DateTimeFormatOptions) =>
    dayToDate(day).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' });
  const from = part(monday, monday.slice(0, 7) === sunday.slice(0, 7)
    ? { day: 'numeric' } : { day: 'numeric', month: 'short' });
  return `${from} – ${part(sunday, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export function shiftDay(day: string, delta: number): string {
  const d = dayToDate(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return dateToDay(d);
}
