import { describe, expect, it } from 'vitest';
import {
  dayCount, indiaInstant, indiaTime, isDay, mayActOn, workedLabel,
} from '@/lib/attendance';
import { can, scopeFilter } from '@/lib/rbac';

const STAFF = ['SALES', 'DEVELOPER', 'MARKETING'] as const;

describe('attendance and leave', () => {
  it('lets staff record and apply, but not correct or approve', () => {
    for (const role of STAFF) {
      expect(can({ role }, 'attendance', 'create')).toBe(true);
      expect(can({ role }, 'leave', 'create')).toBe(true);
      expect(can({ role }, 'attendance', 'update')).toBe(false);
      expect(can({ role }, 'leave', 'approve')).toBe(false);
      expect(scopeFilter({ id: 'me', role }, 'attendance')).toEqual({ userId: 'me' });
      expect(scopeFilter({ id: 'me', role }, 'leave')).toEqual({ userId: 'me' });
    }
  });

  it('lets admins correct and approve', () => {
    for (const role of ['SUPER_ADMIN', 'SUB_ADMIN'] as const) {
      expect(can({ role }, 'attendance', 'update')).toBe(true);
      expect(can({ role }, 'leave', 'approve')).toBe(true);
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
  });
});
