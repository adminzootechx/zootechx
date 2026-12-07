import { describe, expect, it } from 'vitest';
import { planTeam } from '@/lib/project-edit';
import { projectEditSchema } from '@/lib/validators';

const current = [
  { userId: 'raj', roleLabel: 'Tech Lead' },
  { userId: 'ana', roleLabel: 'Developer' },
];

describe('editing a project team', () => {
  it('changes nothing when the team is saved as it was', () => {
    expect(planTeam(current, ['raj', 'ana'], 'raj')).toEqual({ remove: [], add: [], relabel: [] });
  });

  it('hands the lead over and keeps both on the team', () => {
    expect(planTeam(current, ['raj', 'ana'], 'ana').relabel).toEqual([
      { userId: 'raj', roleLabel: 'Developer' },
      { userId: 'ana', roleLabel: 'Tech Lead' },
    ]);
  });

  it('adds a lead who was not ticked, and removes who was unticked', () => {
    expect(planTeam(current, ['raj'], 'sam')).toMatchObject({
      remove: ['ana'],
      add: [{ userId: 'sam', roleLabel: 'Tech Lead' }],
    });
  });
});

describe('project edit form', () => {
  const form = {
    name: 'Site', description: '', status: 'PLANNING', priority: 'MEDIUM', leadDevId: '',
    startDate: '2026-12-10', targetEndDate: '2026-12-20', budgetHours: '40', memberIds: [],
  };

  it('accepts a sensible edit', () => {
    expect(projectEditSchema.safeParse(form).success).toBe(true);
  });

  it('refuses delivery before the start, and hours that are not a number', () => {
    expect(projectEditSchema.safeParse({ ...form, targetEndDate: '2026-12-01' }).success).toBe(false);
    expect(projectEditSchema.safeParse({ ...form, budgetHours: 'lots' }).success).toBe(false);
  });
});
