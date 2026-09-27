import type { Metadata } from 'next';
import { forbidden, notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { can } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import {
  TODO_TEAMS, dateToDay, isTodoTeam, monthGrid, monthLabel, parseMonth, shiftMonth, todayInIndia,
} from '@/lib/todo';
import { eligibleAssignees } from '@/lib/todo-server';
import { TodoList } from './todo-list';
import { TodoCalendar } from './todo-calendar';
import type { TodoItem } from './types';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ team: string }>;
}): Promise<Metadata> {
  const { team } = await params;
  if (!isTodoTeam(team)) return { title: 'To-do' };
  const cfg = TODO_TEAMS[team];
  return { title: cfg.view === 'calendar' ? `${cfg.label} calendar` : `${cfg.label} to-do` };
}

export default async function TodoPage({
  params,
  searchParams,
}: {
  params: Promise<{ team: string }>;
  searchParams: Promise<{ q?: string; person?: string; month?: string }>;
}) {
  const { team } = await params;
  if (!isTodoTeam(team)) notFound();

  const cfg = TODO_TEAMS[team];
  const user = await requirePagePermission(cfg.permission[0], cfg.permission[1]);
  if (!can(user, 'task', 'read')) forbidden();

  const sp = await searchParams;
  const canManage = can(user, 'task', 'assign');
  const people = canManage ? await eligibleAssignees(team) : [];
  // Honoured only for someone allowed to look across the team, and only for a
  // person actually on this list — never a way to read someone else's.
  const person = canManage && sp.person && people.some((p) => p.id === sp.person)
    ? sp.person
    : undefined;
  const q = sp.q?.trim();

  const calendar = cfg.view === 'calendar';
  const today = todayInIndia();
  const month = parseMonth(sp.month);
  const days = calendar ? monthGrid(month) : [];

  const tasks = await prisma.task.findMany({
    where: {
      department: cfg.department,
      status: { not: 'CANCELLED' },
      ...(canManage ? (person ? { assigneeId: person } : {}) : { assigneeId: user.id }),
      ...(q ? { title: { contains: q, mode: 'insensitive' } } : {}),
      // Whole UTC days, so an item stored at midnight by an older path still
      // lands on the grid rather than slipping off its first or last day.
      ...(calendar
        ? { dueDate: { gte: new Date(`${days[0]}T00:00:00.000Z`), lte: new Date(`${days[days.length - 1]}T23:59:59.999Z`) } }
        : {}),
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

  const subtitle = calendar
    ? canManage
      ? 'The marketing team’s work, day by day. Click a date to add to it — for yourself or anyone on the team.'
      : 'Your marketing work, day by day. Click a date to add to it.'
    : canManage
      ? `Every ${cfg.label} to-do across the team. Filter by person, or put one on anyone’s list.`
      : 'Your own list. Only you and the admins can see it.';

  return (
    <>
      <PageHeader
        title={calendar ? `${cfg.label} calendar` : `${cfg.label} to-do`}
        subtitle={subtitle}
      />
      {calendar ? (
        <TodoCalendar
          team={team}
          month={month}
          monthTitle={monthLabel(month)}
          days={days}
          today={today}
          items={items}
          people={people}
          meId={user.id}
          prevMonth={shiftMonth(month, -1)}
          nextMonth={shiftMonth(month, 1)}
          thisMonth={today.slice(0, 7)}
        />
      ) : (
        <TodoList
          team={team}
          label={cfg.label}
          items={items}
          people={people}
          meId={user.id}
          today={today}
        />
      )}
    </>
  );
}
