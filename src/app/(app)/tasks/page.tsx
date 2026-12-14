import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { can } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { dateToDay, todayInIndia } from '@/lib/todo';
import { eligibleAssignees } from '@/lib/todo-server';
import { TodoList } from '../todo/[team]/todo-list';
import type { TodoItem } from '../todo/[team]/types';

export const metadata: Metadata = { title: 'To-do' };

/**
 * The one to-do list. It took the place of the Sales and Software to-do lists
 * and of My tasks, so it shows every task on your list, project tasks included.
 * The Super Admin sees everyone's and can filter by person.
 */
export default async function TodoPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; person?: string }>;
}) {
  const user = await requirePagePermission('task', 'read');
  const sp = await searchParams;

  const canManage = can(user, 'task', 'assign');
  const people = canManage ? await eligibleAssignees('general') : [];
  // Honoured only for someone allowed to look across the team, and only for a
  // person actually on this list — never a way to read someone else's.
  const person = canManage && sp.person && people.some((p) => p.id === sp.person)
    ? sp.person
    : undefined;
  const q = sp.q?.trim();

  const tasks = await prisma.task.findMany({
    where: {
      status: { not: 'CANCELLED' },
      // Ideas are not work yet; they live on the Ideation calendar.
      idea: false,
      ...(canManage ? (person ? { assigneeId: person } : {}) : { assigneeId: user.id }),
      ...(q ? { title: { contains: q, mode: 'insensitive' } } : {}),
    },
    orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    take: 1000,
    select: {
      id: true, title: true, status: true, dueDate: true, assigneeId: true, createdById: true,
      assignee: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
    },
  });

  const items: TodoItem[] = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    day: t.dueDate ? dateToDay(t.dueDate) : null,
    done: t.status === 'DONE',
    assignee: t.assignee,
    addedBy: t.createdById && t.createdById !== t.assigneeId ? t.createdBy?.name ?? null : null,
    // A hint for the page only; every action re-decides this on the server.
    canRewrite: canManage || t.createdById === user.id,
  }));

  return (
    <>
      <PageHeader title="To-do" />
      <TodoList
        team="general"
        label="To-do"
        items={items}
        people={people}
        meId={user.id}
        today={todayInIndia()}
      />
    </>
  );
}
