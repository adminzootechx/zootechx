import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { can, scopeFilter } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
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

/** Minutes after midnight as HH:MM, capped at 24:00. */
const timeLabel = (mins: number) => {
  const m = Math.min(24 * 60, Math.round(mins));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const endMinutes = (e: { startHour: number; hours: unknown }) => e.startHour * 60 + Number(e.hours) * 60;
const fmtHours = (h: number) => h.toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
/** Spreadsheet-style cell: gridlines on every side. */
const cellCls = 'border border-border px-3 py-2';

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
  // The person column only matters when the list can hold more than one person.
  const showPerson = seesAll && !person;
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
        {seesAll && <div className="sm:ml-auto"><TimesheetPersonFilter people={people} week={start} person={person} /></div>}
      </div>

      {(() => {
        const hoursOn = (d: string) =>
          entries.filter((e) => fromDbDay(e.date) === d).reduce((sum, e) => sum + Number(e.hours), 0);
        const perDay = days.map((d) => ({ day: d, hours: hoursOn(d) }));
        const worked = perDay.filter((d) => d.hours > 0).map((d) => d.day);
        return (
          <div className="space-y-6">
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
                    <span className="text-xs tabular text-muted-foreground">{hours > 0 ? `${fmtHours(hours)} h` : '—'}</span>
                  </a>
                );
              })}
            </div>


            <div className="space-y-3">
              <h2 className="text-lg font-semibold">Entries</h2>

              {worked.length === 0 ? (
                <div className="rounded-xl border border-dashed bg-card px-4 py-14 text-center text-sm text-muted-foreground">
                  No hours logged this week.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border bg-card scrollbar-thin">
                  <table className="w-full min-w-[760px] border-collapse text-sm">
                    <thead className="bg-muted/60">
                      <tr className="text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        <th className={`${cellCls} w-36`}>Date</th>
                        {showPerson && <th className={`${cellCls} w-36`}>Person</th>}
                        <th className={`${cellCls} w-20`}>Start</th>
                        <th className={`${cellCls} w-20`}>End</th>
                        <th className={`${cellCls} w-44`}>Project</th>
                        <th className={cellCls}>Work done</th>
                        <th className={`${cellCls} w-12`}><span className="sr-only">Delete</span></th>
                      </tr>
                    </thead>
                    {worked.map((day) => {
                      const rows = entries.filter((e) => fromDbDay(e.date) === day);
                      return (
                        <tbody key={day} id={`day-${day}`} className="scroll-mt-24">
                          {rows.map((e, i) => (
                            <tr key={e.id} className="group align-top hover:bg-muted/30">
                              {i === 0 && (
                                <td rowSpan={rows.length} className={`${cellCls} bg-muted/20 font-medium whitespace-nowrap`}>
                                  {dayLabel(day, true)}
                                </td>
                              )}
                              {showPerson && <td className={`${cellCls} whitespace-nowrap font-medium`}>{e.user.name}</td>}
                              <td className={`${cellCls} font-mono tabular whitespace-nowrap`}>{timeLabel(e.startHour * 60)}</td>
                              <td className={`${cellCls} font-mono tabular whitespace-nowrap`}>{timeLabel(endMinutes(e))}</td>
                              <td className={cellCls}>{e.project?.name ?? <span className="text-muted-foreground">—</span>}</td>
                              <td className={`${cellCls} break-words leading-relaxed`}>{e.description}</td>
                              <td className={`${cellCls} text-center`}>
                                {(seesAll || e.userId === user.id) && (
                                  <div className="opacity-60 transition-opacity group-hover:opacity-100">
                                    <DeleteEntry id={e.id} />
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      );
                    })}
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </>
  );
}
