import type { Action, Resource } from '@/lib/rbac';

/**
 * One to-do list per section of the sidebar, stored as Tasks tagged with the
 * section in `department`.
 *
 * Each list opens for exactly the people who can already see its section —
 * the permission here is the one that section's own pages check — so a
 * developer finds a Software to-do and nothing about Money. Marketing's list is
 * drawn as a calendar; the rest as a list.
 */
export const TODO_TEAMS = {
  sales: { label: 'Sales', department: 'sales', permission: ['lead', 'read'], view: 'list' },
  software: { label: 'Software', department: 'dev', permission: ['project', 'read'], view: 'list' },
  money: { label: 'Money', department: 'finance', permission: ['invoice', 'read'], view: 'list' },
  marketing: { label: 'Marketing', department: 'marketing', permission: ['campaign', 'read'], view: 'calendar' },
} as const satisfies Record<string, {
  label: string; department: string; permission: readonly [Resource, Action]; view: 'list' | 'calendar';
}>;
// The URL says what the sidebar says ("software", "money"); `department` is
// what is stored, and follows the tags Task already used — "dev", "finance" —
// so work tagged by the older task screens lands on the right list.

export type TodoTeam = keyof typeof TODO_TEAMS;

export function isTodoTeam(value: string): value is TodoTeam {
  return Object.hasOwn(TODO_TEAMS, value);
}

/** Which list a stored department tag belongs to, if any. */
export function teamForDepartment(department: string | null): TodoTeam | null {
  if (!department) return null;
  const found = (Object.keys(TODO_TEAMS) as TodoTeam[]).find((t) => TODO_TEAMS[t].department === department);
  return found ?? null;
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

export function shiftDay(day: string, delta: number): string {
  const d = dayToDate(day);
  d.setUTCDate(d.getUTCDate() + delta);
  return dateToDay(d);
}
