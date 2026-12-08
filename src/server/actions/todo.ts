'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { can } from '@/lib/rbac';
import { notify } from '@/lib/notifications';
import { requirePermission } from '@/lib/session';
import { TODO_TEAMS, dayToDate, isTodoTeam, teamForDepartment, type TodoTeam } from '@/lib/todo';
import { eligibleAssignees } from '@/lib/todo-server';
import type { ActionResult } from './billing';

/**
 * To-do lists: the combined list and the Marketing calendar.
 *
 * Private to each person: you see and change only what is on your own list.
 * The Super Admin — the role holding task:assign — sees every list, and
 * can put an item on anyone's. Within your own list there is one more line:
 * what you wrote yourself you may edit or delete, but an item an admin put
 * there you can only tick off, so assigned work cannot quietly disappear.
 *
 * Every check here is repeated on purpose rather than trusted from the page;
 * the page hiding a button is a convenience, never the control.
 */

const todoInput = z.object({
  title: z.string().trim().min(1, 'Write what needs doing').max(200, 'Keep it under 200 characters'),
  day: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a valid date'), z.literal('')]).optional(),
  assigneeId: z.string().optional(),
});

function fail<T = unknown>(err: unknown): ActionResult<T> {
  return { ok: false, error: err instanceof Error ? err.message : 'Something went wrong.' };
}

function refresh(team: TodoTeam) {
  revalidatePath(TODO_TEAMS[team].href);
  revalidatePath('/tasks');
  revalidatePath('/dashboard');
}

/** Only someone who can open that section's list may be handed an item on it. */
async function assertAssignable(team: TodoTeam, assigneeId: string) {
  const people = await eligibleAssignees(team);
  if (!people.some((p) => p.id === assigneeId)) {
    throw new Error(`That person cannot open the ${TODO_TEAMS[team].label} to-do list.`);
  }
}

/**
 * Load a to-do and decide what this person may do to it. Missing, and not
 * yours, read the same from outside: either way there is nothing to change.
 */
async function loadForChange(id: string, need: 'update' | 'delete') {
  const user = await requirePermission('task', need);
  const task = await prisma.task.findUnique({
    where: { id },
    select: { id: true, title: true, department: true, assigneeId: true, createdById: true },
  });
  if (!task) throw new Error('That to-do no longer exists.');
  const team = teamForDepartment(task.department);

  const [resource, action] = TODO_TEAMS[team].permission;
  const canManage = can(user, 'task', 'assign');
  const mine = task.assigneeId === user.id;
  if (!can(user, resource, action) || (!canManage && !mine)) {
    throw new Error('That to-do no longer exists.');
  }

  // Your own list, but an item someone else put there: tick it, nothing more.
  const authored = task.createdById === user.id;
  return { user, task, team, canManage, canRewrite: canManage || authored };
}

export async function createTodoAction(
  team: string,
  raw: unknown
): Promise<ActionResult<{ id: string }>> {
  try {
    if (!isTodoTeam(team)) return { ok: false, error: 'There is no such to-do list.' };

    const parsed = todoInput.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Check the highlighted fields.',
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }

    const user = await requirePermission('task', 'create');
    const [resource, action] = TODO_TEAMS[team].permission;
    if (!can(user, resource, action)) {
      return { ok: false, error: `You cannot open the ${TODO_TEAMS[team].label} to-do list.` };
    }

    const d = parsed.data;
    // A calendar has nowhere to show an undated item; it would just vanish.
    if (TODO_TEAMS[team].view === 'calendar' && !d.day) {
      return { ok: false, error: 'Pick a date for it.', fieldErrors: { day: ['Pick a date for it.'] } };
    }

    const canManage = can(user, 'task', 'assign');
    // Only an admin chooses the owner; everyone else is writing their own list.
    const assigneeId = canManage && d.assigneeId ? d.assigneeId : user.id;
    if (assigneeId !== user.id) await assertAssignable(team, assigneeId);

    const task = await prisma.task.create({
      data: {
        title: d.title,
        department: TODO_TEAMS[team].department,
        assigneeId,
        createdById: user.id,
        dueDate: d.day ? dayToDate(d.day) : null,
        status: 'TODO',
      },
      select: { id: true, title: true },
    });

    if (assigneeId !== user.id) {
      await notify({
        type: 'TASK_ASSIGNED',
        title: `New to-do from ${user.name}: ${task.title}`,
        linkUrl: TODO_TEAMS[team].href,
        alsoUserIds: [assigneeId],
      });
    }

    refresh(team);
    return { ok: true, data: { id: task.id } };
  } catch (err) {
    return fail(err);
  }
}

export async function setTodoDoneAction(id: string, done: boolean): Promise<ActionResult> {
  try {
    const { task, team } = await loadForChange(id, 'update');
    await prisma.task.update({
      where: { id: task.id },
      data: { status: done ? 'DONE' : 'TODO', completedAt: done ? new Date() : null },
    });
    refresh(team);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function updateTodoAction(id: string, raw: unknown): Promise<ActionResult> {
  try {
    const parsed = todoInput.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Check the highlighted fields.',
        fieldErrors: parsed.error.flatten().fieldErrors,
      };
    }

    const { task, team, canManage, canRewrite } = await loadForChange(id, 'update');
    if (!canRewrite) {
      return { ok: false, error: 'This was put on your list by someone else. You can tick it off, not change it.' };
    }

    const d = parsed.data;
    if (TODO_TEAMS[team].view === 'calendar' && !d.day) {
      return { ok: false, error: 'Pick a date for it.', fieldErrors: { day: ['Pick a date for it.'] } };
    }

    const assigneeId = canManage && d.assigneeId ? d.assigneeId : task.assigneeId;
    if (assigneeId && assigneeId !== task.assigneeId) await assertAssignable(team, assigneeId);

    await prisma.task.update({
      where: { id: task.id },
      data: {
        title: d.title,
        dueDate: d.day ? dayToDate(d.day) : null,
        assigneeId,
      },
    });
    refresh(team);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteTodoAction(id: string): Promise<ActionResult> {
  try {
    const { task, team, canRewrite } = await loadForChange(id, 'delete');
    if (!canRewrite) {
      return { ok: false, error: 'This was put on your list by someone else. You can tick it off, not delete it.' };
    }
    await prisma.task.delete({ where: { id: task.id } });
    refresh(team);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
