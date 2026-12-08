import { describe, expect, it } from 'vitest';
import {
  dayCount, dayMark, indiaInstant, indiaTime, isDay, leaveDays, mayActOn, workedLabel,
} from '@/lib/attendance';
import { can, scopeFilter } from '@/lib/rbac';

const STAFF = ['SALES', 'DEVELOPER', 'MARKETING'] as const;

describe('attendance and leave', () => {
  it('lets staff see their own attendance and apply for leave, but not mark or approve', () => {
    for (const role of [...STAFF, 'ACCOUNTS'] as const) {
      expect(can({ role }, 'attendance', 'read')).toBe(true);
      // Staff no longer check themselves in: only the admin marks attendance.
      expect(can({ role }, 'attendance', 'create')).toBe(false);
      expect(can({ role }, 'leave', 'create')).toBe(true);
      expect(can({ role }, 'attendance', 'update')).toBe(false);
      expect(can({ role }, 'leave', 'approve')).toBe(false);
      expect(scopeFilter({ id: 'me', role }, 'attendance')).toEqual({ userId: 'me' });
      expect(scopeFilter({ id: 'me', role }, 'leave')).toEqual({ userId: 'me' });
    }
  });

  it('lets the Super Admin correct and approve, and nobody else', () => {
    expect(can({ role: 'SUPER_ADMIN' }, 'attendance', 'update')).toBe(true);
    expect(can({ role: 'SUPER_ADMIN' }, 'leave', 'approve')).toBe(true);
    for (const role of ['SUB_ADMIN', 'ACCOUNTS'] as const) {
      expect(can({ role }, 'leave', 'approve'), role).toBe(false);
    }
  });

  it('gives portal clients nothing', () => {
    for (const action of ['read', 'create', 'update', 'approve'] as const) {
      expect(can({ role: 'CLIENT' }, 'attendance', action)).toBe(false);
      expect(can({ role: 'CLIENT' }, 'leave', action)).toBe(false);
    }
  });

  it('stops a Sub admin signing off their own or a Super admin record', () => {
    const sub = { id: 's', role: 'SUB_ADMIN' as const };
    expect(mayActOn(sub, { id: 'd', role: 'DEVELOPER' })).toBe(true);
    expect(mayActOn(sub, sub)).toBe(false);
    expect(mayActOn(sub, { id: 'a', role: 'SUPER_ADMIN' })).toBe(false);
    expect(mayActOn({ id: 'a', role: 'SUPER_ADMIN' }, { id: 'a', role: 'SUPER_ADMIN' })).toBe(true);
  });

  it('counts days and keeps India time', () => {
    expect(dayCount('2026-02-27', '2026-03-02')).toBe(4);
    expect(isDay('2026-02-30')).toBe(false);
    const inAt = indiaInstant('2026-09-01', '09:30');
    expect(inAt.toISOString()).toBe('2026-09-01T04:00:00.000Z');
    expect(indiaTime(inAt)).toBe('09:30');
    expect(workedLabel(inAt, indiaInstant('2026-09-01', '18:05'))).toBe('8 h 35 m');
    expect(workedLabel(inAt, null)).toBe('—');
    expect(workedLabel(null, null)).toBe('—');
  });
});

describe('what a day shows', () => {
  it('shows the mark, with approved leave explaining an absence', () => {
    expect(dayMark('PRESENT', null)).toBe('present');
    expect(dayMark('ABSENT', null)).toBe('absent');
    expect(dayMark(null, 'APPROVED')).toBe('leave');
    expect(dayMark('ABSENT', 'APPROVED')).toBe('leave');
    // Came in despite the leave.
    expect(dayMark('PRESENT', 'APPROVED')).toBe('present');
    expect(dayMark(null, 'PENDING')).toBe('leave-requested');
    expect(dayMark('ABSENT', 'PENDING')).toBe('absent');
    expect(dayMark(null, null)).toBeNull();
  });

  it('spreads leave across its days, clipped to the month, future days included', () => {
    const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
    const map = leaveDays([
      { userId: 'a', fromDay: d('2026-11-29'), toDay: d('2026-12-02'), status: 'APPROVED' },
      { userId: 'b', fromDay: d('2026-12-30'), toDay: d('2027-01-03'), status: 'PENDING' },
      { userId: 'c', fromDay: d('2026-12-10'), toDay: d('2026-12-10'), status: 'REJECTED' },
    ], '2026-12-01', '2026-12-31');
    expect([...map.keys()].filter((k) => k.startsWith('a:'))).toEqual(['a:2026-12-01', 'a:2026-12-02']);
    expect(map.get('b:2026-12-30')).toBe('PENDING');
    expect(map.get('b:2026-12-31')).toBe('PENDING');
    expect(map.has('b:2027-01-01')).toBe(false);
    expect(map.has('c:2026-12-10')).toBe(false);
  });

  it('prefers approved where approved and pending overlap', () => {
    const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
    const map = leaveDays([
      { userId: 'a', fromDay: d('2026-12-05'), toDay: d('2026-12-06'), status: 'APPROVED' },
      { userId: 'a', fromDay: d('2026-12-06'), toDay: d('2026-12-07'), status: 'PENDING' },
    ], '2026-12-01', '2026-12-31');
    expect(map.get('a:2026-12-06')).toBe('APPROVED');
    expect(map.get('a:2026-12-07')).toBe('PENDING');
  });
});
