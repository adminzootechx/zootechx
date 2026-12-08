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
import { AddEntry, DeleteEntry, ExportCsv, TimesheetPersonFilter } from './controls';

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

      {(() => {
        const hoursOn = (d: string) =>
          entries.filter((e) => fromDbDay(e.date) === d).reduce((sum, e) => sum + Number(e.hours), 0);
        const perDay = days.map((d) => ({ day: d, hours: hoursOn(d) }));
        const peak = Math.max(8, ...perDay.map((d) => d.hours));
        const daysWorked = perDay.filter((d) => d.hours > 0).length;
        const worked = perDay.filter((d) => d.hours > 0).map((d) => d.day);
        const csvRows = entries.map((e) => ({
          date: fromDbDay(e.date),
          person: e.user.name,
          start: hourLabel(e.startHour),
          end: hourLabel(Math.min(24, e.startHour + Math.ceil(Number(e.hours)))),
          hours: Number(e.hours).toFixed(2),
          project: e.project?.name ?? '',
          work: e.description,
        }));
        const stats = [
          { label: 'Hours this week', value: `${total.toFixed(1)}h` },
          { label: 'Days worked', value: `${daysWorked} of 7` },
          { label: 'Average per day worked', value: `${daysWorked ? (total / daysWorked).toFixed(1) : '0.0'}h` },
          { label: 'Entries', value: String(entries.length) },
        ];
        const topPerson = perPerson[0]?.[1] ?? 0;
        return (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {stats.map((s) => (
                <div key={s.label} className="rounded-xl border bg-card p-4">
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                  <p className="mt-1 text-2xl font-semibold tabular">{s.value}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-2">
              {perDay.map(({ day, hours }) => {
                const isToday = day === today;
                return (
                  <a
                    key={day}
                    href={hours > 0 ? `#day-${day}` : undefined}
                    className={`flex flex-col rounded-xl border bg-card p-3 transition-colors ${hours > 0 ? 'hover:border-foreground/30' : 'opacity-60'} ${isToday ? 'ring-2 ring-primary/40' : ''}`}
                  >
                    <span className="text-xs font-medium uppercase text-muted-foreground">
                      {toDbDay(day).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}
                    </span>
                    <span className="text-lg font-semibold">{Number(day.slice(8))}</span>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(hours / peak) * 100}%` }} />
                    </div>
                    <span className="mt-1.5 text-xs tabular text-muted-foreground">{hours ? `${hours.toFixed(1)}h` : '—'}</span>
                  </a>
                );
              })}
            </div>

            {perPerson.length > 0 && (
              <Card>
                <CardHeader className="pb-3"><CardTitle className="text-base">Hours by person</CardTitle></CardHeader>
                <CardContent className="space-y-3 pt-0">
                  {perPerson.map(([name, h]) => (
                    <div key={name} className="flex items-center gap-3 text-sm">
                      <span className="w-32 truncate">{name}</span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(h / topPerson) * 100}%` }} />
                      </div>
                      <span className="w-16 text-right font-semibold tabular">{h.toFixed(2)}h</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Entries</h2>
                <ExportCsv rows={csvRows} filename={`timesheet-${start}.csv`} />
              </div>

              {worked.length === 0 && (
                <div className="rounded-xl border border-dashed bg-card px-4 py-14 text-center text-sm text-muted-foreground">
                  No hours logged this week.
                </div>
              )}

              {worked.map((day) => {
                const rows = entries.filter((e) => fromDbDay(e.date) === day);
                const dayTotal = rows.reduce((sum, e) => sum + Number(e.hours), 0);
                return (
                  <Card key={day} id={`day-${day}`} className="scroll-mt-24 overflow-hidden">
                    <div className="flex items-center justify-between border-b bg-muted/40 px-5 py-3">
                      <p className="font-semibold">{dayLabel(day, true)}</p>
                      <span className="rounded-full bg-background px-3 py-1 text-sm font-semibold tabular shadow-sm">
                        {dayTotal.toFixed(2)}h
                      </span>
                    </div>
                    <ul className="divide-y">
                      {rows.map((e) => (
                        <li key={e.id} className="group flex items-start gap-4 px-5 py-4">
                          <div className="w-28 shrink-0">
                            <p className="font-mono text-sm tabular">
                              {hourLabel(e.startHour)} – {hourLabel(Math.min(24, e.startHour + Math.ceil(Number(e.hours))))}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground tabular">{Number(e.hours).toFixed(2)} hours</p>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="break-words leading-relaxed">{e.description}</p>
                            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                              {seesAll && (
                                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-[10px] font-semibold text-foreground">
                                    {e.user.name.slice(0, 1).toUpperCase()}
                                  </span>
                                  {e.user.name}
                                </span>
                              )}
                              {e.project && (
                                <span className="rounded-md bg-muted px-2 py-0.5 font-medium">{e.project.name}</span>
                              )}
                            </div>
                          </div>
                          {(seesAll || e.userId === user.id) && (
                            <div className="shrink-0 opacity-60 transition-opacity group-hover:opacity-100">
                              <DeleteEntry id={e.id} />
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Card>
                );
              })}
            </div>
          </div>
        );
      })()}
    </>
  );
}
