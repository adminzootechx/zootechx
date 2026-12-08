import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { can, scopeFilter } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { dayLabel, fromDbDay, toDbDay } from '@/lib/attendance';
import { shiftDay, todayInIndia } from '@/lib/todo';
import { staffOnly } from '@/lib/attendance-server';
import { AddEntry, DeleteEntry, TimesheetPersonFilter } from './controls';

export const metadata: Metadata = { title: 'Timesheet' };

/** Monday of the week holding `day`. */
function weekStart(day: string): string {
  const dow = (toDbDay(day).getUTCDay() + 6) % 7;
  return shiftDay(day, -dow);
}

const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;

export default async function TimesheetPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; person?: string }>;
}) {
  const user = await requirePagePermission('timesheet', 'read');
  const sp = await searchParams;
  const today = todayInIndia();
  const start = weekStart(sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : today);
  const end = shiftDay(start, 6);

  // Only a role with no row scope (the Super Admin) sees everyone's.
  const seesAll = Object.keys(scopeFilter(user, 'timesheet')).length === 0;
  const people = seesAll
    ? await prisma.user.findMany({
        where: { deletedAt: null, status: 'ACTIVE', role: staffOnly },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      })
    : [];
  const person = seesAll && people.some((p) => p.id === sp.person) ? sp.person : undefined;

  const [entries, projects] = await Promise.all([
    prisma.timesheetEntry.findMany({
      where: {
        ...(seesAll ? (person ? { userId: person } : {}) : { userId: user.id }),
        date: { gte: toDbDay(start), lte: toDbDay(end) },
      },
      orderBy: [{ date: 'asc' }, { startHour: 'asc' }],
      include: {
        user: { select: { name: true } },
        project: { select: { name: true } },
      },
    }),
    can(user, 'project', 'read')
      ? prisma.project.findMany({
          where: { ...scopeFilter(user, 'project'), status: { notIn: ['CLOSED', 'CANCELLED'] } },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      : [],
  ]);

  const days = Array.from({ length: 7 }, (_, i) => shiftDay(start, i));
  const total = entries.reduce((s, e) => s + Number(e.hours), 0);
  const perPerson = seesAll && !person
    ? Object.entries(entries.reduce<Record<string, number>>((acc, e) => {
        acc[e.user.name] = (acc[e.user.name] ?? 0) + Number(e.hours);
        return acc;
      }, {})).sort((a, b) => b[1] - a[1])
    : [];
  const qs = (week: string) => `/timesheet?week=${week}${person ? `&person=${person}` : ''}`;

  return (
    <>
      <PageHeader
        title="Timesheet"
        action={can(user, 'timesheet', 'create') ? <AddEntry today={today} projects={projects} /> : undefined}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" asChild aria-label="Previous week">
          <Link href={qs(shiftDay(start, -7))}><ChevronLeft /></Link>
        </Button>
        <p className="text-sm font-medium">{dayLabel(start)} – {dayLabel(end)}</p>
        <Button variant="outline" size="icon" asChild aria-label="Next week">
          <Link href={qs(shiftDay(start, 7))}><ChevronRight /></Link>
        </Button>
        {start !== weekStart(today) && (
          <Button variant="ghost" size="sm" asChild><Link href={qs(today)}>This week</Link></Button>
        )}
        <p className="text-sm text-muted-foreground sm:ml-auto">
          Total <span className="font-semibold text-foreground tabular">{total.toFixed(2)}h</span>
        </p>
        {seesAll && <TimesheetPersonFilter people={people} week={start} person={person} />}
      </div>

      {perPerson.length > 0 && (
        <Card className="mb-4">
          <CardHeader className="pb-3"><CardTitle className="text-base">Hours by person</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-x-6 gap-y-2 pt-0 text-sm">
            {perPerson.map(([name, h]) => (
              <span key={name}>{name} <span className="font-semibold tabular">{h.toFixed(2)}h</span></span>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="space-y-3">
        {days.map((day) => {
          const rows = entries.filter((e) => fromDbDay(e.date) === day);
          const dayTotal = rows.reduce((s, e) => s + Number(e.hours), 0);
          return (
            <Card key={day}>
              <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm">{dayLabel(day, true)}</CardTitle>
                <span className="text-xs text-muted-foreground tabular">{dayTotal ? `${dayTotal.toFixed(2)}h` : '—'}</span>
              </CardHeader>
              {rows.length > 0 && (
                <CardContent className="pt-0">
                  <ul className="divide-y">
                    {rows.map((e) => (
                      <li key={e.id} className="flex items-start gap-3 py-2 text-sm">
                        <span className="w-28 shrink-0 font-mono text-xs text-muted-foreground">
                          {hourLabel(e.startHour)} · {Number(e.hours).toFixed(2)}h
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words">{e.description}</p>
                          <p className="text-xs text-muted-foreground">
                            {[seesAll ? e.user.name : null, e.project?.name].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        {(seesAll || e.userId === user.id) && <DeleteEntry id={e.id} />}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
