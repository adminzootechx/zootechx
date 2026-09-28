import { describe, expect, it } from 'vitest';
import {
  TODO_TEAMS, dateToDay, dayToDate, isTodoTeam, monthGrid, parseMonth, shiftDay, shiftMonth, teamForDepartment,
} from '../src/lib/todo';

const utcDay = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

describe('to-do dates', () => {
  it('stores a day at noon UTC and reads the same day back', () => {
    expect(dayToDate('2026-09-27').toISOString()).toBe('2026-09-27T12:00:00.000Z');
    expect(dateToDay(dayToDate('2026-09-27'))).toBe('2026-09-27');
  });

  it('reads a midnight-UTC value from an older path as that same day', () => {
    expect(dateToDay(new Date('2026-09-27T00:00:00.000Z'))).toBe('2026-09-27');
  });

  it('shifts days across month and year ends', () => {
    expect(shiftDay('2026-09-30', 1)).toBe('2026-10-01');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('shifts months across year ends', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('falls back to the current month for anything that is not YYYY-MM', () => {
    for (const bad of ['2026-13', '2026-00', '26-09', 'nope', '2026-9', undefined]) {
      expect(parseMonth(bad)).toMatch(/^\d{4}-\d{2}$/);
      expect(parseMonth(bad)).not.toBe(bad);
    }
    expect(parseMonth('2026-09')).toBe('2026-09');
  });

  it('refuses years a business calendar never needs, instead of crashing on them', () => {
    // 9999-12 pads into year 10000, which the database cannot store;
    // 0050 would be read by Date.UTC as 1950.
    for (const bad of ['9999-12', '10000-01', '0050-06', '1999-12', '2100-01']) {
      expect(parseMonth(bad)).not.toBe(bad);
    }
    for (const good of ['2000-01', '2026-12', '2099-12']) expect(parseMonth(good)).toBe(good);
    // The last month allowed still builds a grid of real dates.
    expect(monthGrid('2099-12').every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true);
  });
});

describe('the month grid', () => {
  for (const month of ['2026-09', '2026-02', '2027-02', '2026-06', '2026-12', '2028-02']) {
    it(`lays out ${month} as whole weeks starting on Monday`, () => {
      const days = monthGrid(month);
      expect(days.length % 7).toBe(0);
      expect(utcDay(days[0])).toBe(1); // Monday
      expect(utcDay(days[days.length - 1])).toBe(0); // Sunday

      // Every day of the month is there, once, in order.
      const inMonth = days.filter((d) => d.startsWith(month));
      const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
      expect(inMonth.length).toBe(last);
      expect(inMonth[0]).toBe(`${month}-01`);

      // Consecutive, with no gaps or repeats across the padding.
      for (let i = 1; i < days.length; i++) {
        expect(shiftDay(days[i - 1], 1)).toBe(days[i]);
      }
    });
  }

  it('adds no padding when the month starts on a Monday and fills four weeks exactly', () => {
    // February 2027 begins on a Monday and has 28 days.
    const days = monthGrid('2027-02');
    expect(days).toHaveLength(28);
    expect(days[0]).toBe('2027-02-01');
  });
});

describe('which lists exist', () => {
  it('knows the four sections', () => {
    for (const t of ['sales', 'software', 'money', 'marketing']) expect(isTodoTeam(t)).toBe(true);
  });

  it('is not fooled by names every object inherits', () => {
    for (const t of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'issues', '']) {
      expect(isTodoTeam(t)).toBe(false);
    }
  });

  it('stores the department tags Task already used, not the URL names', () => {
    expect(TODO_TEAMS.software.department).toBe('dev');
    expect(TODO_TEAMS.money.department).toBe('finance');
    expect(teamForDepartment('dev')).toBe('software');
    expect(teamForDepartment('finance')).toBe('money');
    expect(teamForDepartment('marketing')).toBe('marketing');
  });

  it('files an unknown or empty tag under no list', () => {
    for (const d of ['software', 'money', 'ops', '', null]) expect(teamForDepartment(d)).toBeNull();
  });
});
