import type { Metadata } from 'next';
import { forbidden, notFound, redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { can } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import {
  TODO_TEAMS, dateToDay, isTodoTeam, monthGrid, monthLabel, parseMonth, parseWeek, shiftDay, shiftMonth,
  todayInIndia, weekGrid, weekLabel, weekStart,
} from '@/lib/todo';
import { isChannel, stageOf } from '@/lib/content';
import { eligibleAssignees } from '@/lib/todo-server';
import { TodoList } from './todo-list';
import { ContentCalendar } from './content-calendar';
import type { PostItem } from './types';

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
  searchParams: Promise<{ q?: string; person?: string; month?: string; view?: string; week?: string; tab?: string }>;
}) {
  const { team } = await params;
  // The Sales and Software lists were merged into the one on /tasks.
  if (team === 'sales' || team === 'software' || team === 'general') redirect('/tasks');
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
  const ideas = calendar && sp.tab === 'ideas';
  const weekly = sp.view === 'week';
  const monday = parseWeek(sp.week);
  const month = parseMonth(sp.month);
  const days = !calendar ? [] : weekly ? weekGrid(monday) : monthGrid(month);
  // Switching view stays where you were: today's week if it is on screen,
  // otherwise the first week of the month; and back to the week's month.
  const nav = weekly ? {
    title: weekLabel(monday),
    prev: { week: shiftDay(monday, -7) }, next: { week: shiftDay(monday, 7) },
    current: { week: weekStart(today) }, isCurrent: monday === weekStart(today),
    otherView: { month: shiftDay(monday, 3).slice(0, 7) },
  } : {
    title: monthLabel(month),
    prev: { month: shiftMonth(month, -1) }, next: { month: shiftMonth(month, 1) },
    current: { month: today.slice(0, 7) }, isCurrent: month === today.slice(0, 7),
    otherView: { week: weekStart(today.startsWith(month) ? today : `${month}-01`) },
  };

  const tasks = await prisma.task.findMany({
    where: {
      department: cfg.department,
      idea: ideas,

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
      description: true, channels: true, format: true, postTime: true,
      assignee: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
    },
  });

  const items: PostItem[] = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    day: t.dueDate ? dateToDay(t.dueDate) : null,
    done: t.status === 'DONE',
    assignee: t.assignee,
    addedBy: t.createdById && t.createdById !== t.assigneeId ? t.createdBy?.name ?? null : null,
    // A hint for the page only; every action re-decides this on the server.
    canRewrite: canManage || t.createdById === user.id,
    channels: t.channels.filter(isChannel),
    format: t.format ?? '',
    time: t.postTime ?? '',
    notes: t.description ?? '',
    stage: stageOf(t.status),
  }));

  return (
    <>
      <PageHeader
        title={calendar ? `${cfg.label} calendar` : `${cfg.label} to-do`}
      />
      {calendar ? (
        <ContentCalendar
          ideas={ideas}
          view={weekly ? 'week' : 'month'}
          month={month}
          nav={nav}
          days={days}
          today={today}
          items={items}
          people={people}
          meId={user.id}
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
