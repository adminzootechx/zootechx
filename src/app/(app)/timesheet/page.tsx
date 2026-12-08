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

      {(() => {
        const worked = days.filter((d) => entries.some((e) => fromDbDay(e.date) === d));
        const csvRows = entries.map((e) => ({
          date: fromDbDay(e.date),
          person: e.user.name,
          start: hourLabel(e.startHour),
          end: hourLabel(Math.min(24, e.startHour + Math.ceil(Number(e.hours)))),
          hours: Number(e.hours).toFixed(2),
          project: e.project?.name ?? '',
          work: e.description,
        }));
        return (
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base">Entries</CardTitle>
              <ExportCsv rows={csvRows} filename={`timesheet-${start}.csv`} />
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead>
                  <tr className="border-y bg-muted/50 text-left text-xs text-muted-foreground">
                    <th className="w-36 px-4 py-2 font-medium">Date</th>
                    {seesAll && <th className="w-36 px-4 py-2 font-medium">Person</th>}
                    <th className="w-24 px-4 py-2 font-medium">Time</th>
                    <th className="w-20 px-4 py-2 text-right font-medium">Hours</th>
                    <th className="w-40 px-4 py-2 font-medium">Project</th>
                    <th className="px-4 py-2 font-medium">Work done</th>
                    <th className="w-12 px-2 py-2"><span className="sr-only">Delete</span></th>
                  </tr>
                </thead>
                <tbody>
                  {worked.length === 0 && (
                    <tr><td colSpan={seesAll ? 7 : 6} className="px-4 py-10 text-center text-muted-foreground">No hours logged this week.</td></tr>
                  )}
                  {worked.map((day) => {
                    const rows = entries.filter((e) => fromDbDay(e.date) === day);
                    const dayTotal = rows.reduce((sum, e) => sum + Number(e.hours), 0);
                    return [
                      ...rows.map((e, i) => (
                        <tr key={e.id} className="border-b align-top">
                          <td className="px-4 py-2 font-medium">{i === 0 ? dayLabel(day, true) : ''}</td>
                          {seesAll && <td className="px-4 py-2">{e.user.name}</td>}
                          <td className="px-4 py-2 font-mono text-xs tabular">
                            {hourLabel(e.startHour)}–{hourLabel(Math.min(24, e.startHour + Math.ceil(Number(e.hours))))}
                          </td>
                          <td className="px-4 py-2 text-right tabular">{Number(e.hours).toFixed(2)}</td>
                          <td className="px-4 py-2 text-muted-foreground">{e.project?.name ?? '—'}</td>
                          <td className="px-4 py-2 break-words">{e.description}</td>
                          <td className="px-2 py-1 text-right">
                            {(seesAll || e.userId === user.id) && <DeleteEntry id={e.id} />}
                          </td>
                        </tr>
                      )),
                      <tr key={`${day}-total`} className="border-b bg-muted/30 text-xs">
                        <td colSpan={seesAll ? 3 : 2} className="px-4 py-1.5 text-right text-muted-foreground">Day total</td>
                        <td className="px-4 py-1.5 text-right font-semibold tabular">{dayTotal.toFixed(2)}</td>
                        <td colSpan={3} />
                      </tr>,
                    ];
                  })}
                </tbody>
                {worked.length > 0 && (
                  <tfoot>
                    <tr className="bg-muted/50 font-semibold">
                      <td colSpan={seesAll ? 3 : 2} className="px-4 py-2 text-right">Week total</td>
                      <td className="px-4 py-2 text-right tabular">{total.toFixed(2)}</td>
                      <td colSpan={3} />
                    </tr>
                  </tfoot>
                )}
              </table>
            </CardContent>
          </Card>
        );
      })()}
    </>
  );
}
