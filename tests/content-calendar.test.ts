import { beforeEach, describe, expect, it, vi } from 'vitest';

const { task, session } = vi.hoisted(() => ({
  task: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
  session: { user: { id: 'me', name: 'Me', role: 'MARKETING', grants: [] as string[], disabled: [] as string[] } },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/db', () => ({ prisma: { task } }));
vi.mock('@/lib/notifications', () => ({ notify: vi.fn() }));
vi.mock('@/lib/todo-server', () => ({ eligibleAssignees: vi.fn(async () => []) }));
vi.mock('@/lib/session', () => ({ requirePermission: vi.fn(async () => session.user) }));

import { createTodoAction, moveTodoAction, planIdeaAction, setStageAction, updateTodoAction } from '@/server/actions/todo';
import { CHANNELS, CHANNEL_KEYS, defaultTitle, formatsFor, stageOf, timeLabel } from '@/lib/content';
import { parseWeek, weekGrid, weekLabel, weekStart } from '@/lib/todo';

const stored = (over = {}) => ({
  id: 't1', title: 'Post', department: 'marketing', status: 'TODO', assigneeId: 'me', createdById: 'me', ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  session.user.role = 'MARKETING';
  task.create.mockResolvedValue({ id: 't1', title: 'Post' });
});

describe('moving a post', () => {
  it('changes only the date', async () => {
    task.findUnique.mockResolvedValue(stored());
    expect(await moveTodoAction('t1', '2026-12-18')).toEqual({ ok: true });
    expect(task.update).toHaveBeenCalledWith({
      where: { id: 't1' }, data: { dueDate: new Date('2026-12-18T12:00:00.000Z') },
    });
  });

  it('refuses a marketer moving what an admin planned', async () => {
    task.findUnique.mockResolvedValue(stored({ createdById: 'admin' }));
    expect((await moveTodoAction('t1', '2026-12-18')).ok).toBe(false);
    expect(task.update).not.toHaveBeenCalled();
  });

  it("refuses someone else's post, and lets the Super Admin move it", async () => {
    task.findUnique.mockResolvedValue(stored({ assigneeId: 'other', createdById: 'other' }));
    expect((await moveTodoAction('t1', '2026-12-18')).ok).toBe(false);
    session.user.role = 'SUPER_ADMIN';
    expect((await moveTodoAction('t1', '2026-12-18')).ok).toBe(true);
  });

  it('refuses a date that is not one', async () => {
    for (const bad of ['', '2026-13-45', 'tomorrow']) expect((await moveTodoAction('t1', bad)).ok).toBe(false);
    expect(task.findUnique).not.toHaveBeenCalled();
  });
});

describe('the stage of a post', () => {
  it('can be set on work an admin assigned, and Posted records when', async () => {
    task.findUnique.mockResolvedValue(stored({ createdById: 'admin' }));
    expect(await setStageAction('t1', 'DONE')).toEqual({ ok: true });
    expect(task.update.mock.calls[0][0].data).toEqual({ status: 'DONE', completedAt: expect.any(Date) });
  });

  it('refuses a stage the calendar does not have', async () => {
    expect((await setStageAction('t1', 'CANCELLED')).ok).toBe(false);
  });

  it('keeps the original posted date when saved again unchanged', async () => {
    task.findUnique.mockResolvedValue(stored({ status: 'DONE' }));
    await updateTodoAction('t1', { title: 'Post', day: '2026-12-18', stage: 'DONE' });
    expect(task.update.mock.calls[0][0].data).not.toHaveProperty('completedAt');
  });

  it('shows a status with no stage as still planned', () => {
    expect(stageOf('BLOCKED')).toBe('TODO');
    expect(stageOf('REVIEW')).toBe('REVIEW');
  });
});

describe('what a post carries', () => {
  it('stores platforms once each, with format, time and notes', async () => {
    await createTodoAction('marketing', {
      title: 'Launch', day: '2026-12-18', channels: ['instagram', 'tiktok', 'instagram'],
      format: 'Reel', postTime: '18:30', notes: '#launch',
    });
    expect(task.create.mock.calls[0][0].data).toMatchObject({
      channels: ['instagram', 'tiktok'], format: 'Reel', postTime: '18:30', description: '#launch',
    });
  });

  it('refuses unknown platforms, formats and times', async () => {
    const post = { title: 'Launch', day: '2026-12-18' };
    expect((await createTodoAction('marketing', { ...post, channels: ['myspace'] })).ok).toBe(false);
    expect((await createTodoAction('marketing', { ...post, format: 'Hologram' })).ok).toBe(false);
    expect((await createTodoAction('marketing', { ...post, postTime: '25:00' })).ok).toBe(false);
    expect(task.create).not.toHaveBeenCalled();
  });

  it('never touches those fields on the plain to-do list', async () => {
    task.findUnique.mockResolvedValue(stored({ department: 'general' }));
    await updateTodoAction('t1', { title: 'Call', day: '', channels: ['x'], notes: 'hi' });
    expect(Object.keys(task.update.mock.calls[0][0].data).sort()).toEqual(['assigneeId', 'dueDate', 'title']);
  });

  it('names an untitled post after its platforms', () => {
    expect(defaultTitle(['instagram'], 'Reel')).toBe('Instagram Reel');
    expect(defaultTitle(['tiktok', 'x'], '')).toBe('TikTok + X post');
    expect(defaultTitle([], '')).toBe('');
  });

  it('gives every platform formats, and lists shared ones once', () => {
    for (const c of CHANNEL_KEYS) expect(CHANNELS[c].formats.length).toBeGreaterThan(0);
    expect(formatsFor(['instagram', 'facebook']).filter((f) => f === 'Reel')).toHaveLength(1);
  });

  it('reads times the way people say them', () => {
    expect(['00:00', '09:05', '12:00', '18:30'].map(timeLabel)).toEqual(['12 am', '9:05 am', '12 pm', '6:30 pm']);
  });
});

describe('ideas', () => {
  const idea = { title: 'A day in the studio', day: '2026-12-18', idea: true };

  it('are stored apart from work, and only on the Marketing calendar', async () => {
    await createTodoAction('marketing', idea);
    expect(task.create.mock.calls[0][0].data.idea).toBe(true);
    await createTodoAction('marketing', { ...idea, idea: undefined });
    expect(task.create.mock.calls[1][0].data.idea).toBe(false);
    await createTodoAction('general', idea);
    expect(task.create.mock.calls[2][0].data.idea).toBe(false);
  });

  it('cannot be turned back from work by an ordinary edit', async () => {
    task.findUnique.mockResolvedValue(stored());
    await updateTodoAction('t1', idea);
    expect(task.update.mock.calls[0][0].data).not.toHaveProperty('idea');
  });

  it('become work for their owner, even when an admin suggested them', async () => {
    task.findUnique.mockResolvedValue(stored({ createdById: 'admin' }));
    expect(await planIdeaAction('t1')).toEqual({ ok: true });
    expect(task.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: { idea: false } });
  });

  it("stay out of reach when they are someone else's", async () => {
    task.findUnique.mockResolvedValue(stored({ assigneeId: 'other', createdById: 'other' }));
    expect((await planIdeaAction('t1')).ok).toBe(false);
    expect(task.update).not.toHaveBeenCalled();
  });
});

describe('the week on screen', () => {
  it('runs Monday to Sunday, across a year end', () => {
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(weekStart('2026-12-20')).toBe('2026-12-14');
    expect(weekGrid('2026-12-28').at(-1)).toBe('2027-01-03');
    expect(weekLabel('2026-12-28')).toMatch(/^28 Dec – 3 Jan 2027$/);
  });

  it('falls back to this week for a date that does not exist', () => {
    expect(parseWeek('2026-02-31')).toBe(parseWeek(undefined));
    expect(parseWeek('2026-12-17')).toBe('2026-12-14');
  });
});
