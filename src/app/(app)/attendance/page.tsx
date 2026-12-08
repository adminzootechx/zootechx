import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { can, ROLE_LABELS } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { monthGrid, monthLabel, parseMonth, shiftMonth, todayInIndia } from '@/lib/todo';
import {
  DAY_MARK_LABELS, dayLabel, dayMark, fromDbDay, leaveDays, mayActOn, toDbDay, type DayMark,
} from '@/lib/attendance';
import { MarkButtons, MarkRestButton, PersonFilter } from './controls';

export const metadata: Metadata = { title: 'Attendance' };

const MARK_STYLE: Record<DayMark, 'success' | 'destructive' | 'warning' | 'outline'> = {
  present: 'success',
  absent: 'destructive',
  leave: 'warning',
  'leave-requested': 'outline',
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; person?: string; day?: string }>;
}) {
  const user = await requirePagePermission('attendance', 'read');

  // Only an admin marks attendance and sees everyone's; staff see their own.
  const manages = can(user, 'attendance', 'update');
  const sp = await searchParams;
  const month = parseMonth(sp.month);
  const today = todayInIndia();
  const first = `${month}-01`;
  const last = fromDbDay(new Date(toDbDay(`${shiftMonth(month, 1)}-01`).getTime() - 86_400_000));

  const people = manages
    ? await prisma.user.findMany({
        where: { deletedAt: null, status: 'ACTIVE', role: { in: ['SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'] } },
        select: { id: true, name: true, role: true },
        orderBy: { name: 'asc' },
      })
    : [];
  const person = manages && people.some((p) => p.id === sp.person) ? sp.person : undefined;
  // Whose days the calendar shows: one person, or (for an admin) everyone.
  const who = manages ? (person ? [person] : people.map((p) => p.id)) : [user.id];

  const [records, leaves] = await Promise.all([
    prisma.attendance.findMany({
      where: { userId: { in: who }, day: { gte: toDbDay(first), lte: toDbDay(last) } },
      select: { userId: true, day: true, status: true },
    }),
    prisma.leaveRequest.findMany({
      where: {
        userId: { in: who },
        status: { in: ['APPROVED', 'PENDING'] },
        fromDay: { lte: toDbDay(last) },
        toDay: { gte: toDbDay(first) },
      },
      select: { userId: true, fromDay: true, toDay: true, status: true },
    }),
  ]);

  const marked = new Map(records.map((r) => [`${r.userId}:${fromDbDay(r.day)}`, r.status]));
  const onLeave = leaveDays(leaves, first, last);
  const markOf = (userId: string, day: string) =>
    dayMark(marked.get(`${userId}:${day}`), onLeave.get(`${userId}:${day}`));

  const days = monthGrid(month);
  const monthHref = (m: string) => `/attendance?month=${m}${person ? `&person=${person}` : ''}`;
  const selected = sp.day?.startsWith(month) && days.includes(sp.day)
    ? sp.day
    : today.startsWith(month) ? today : first;

  // One person's month at a glance.
  const single = !manages || person ? (person ?? user.id) : null;
  const totals = { present: 0, absent: 0, leave: 0 };
  if (single) {
    for (let d = first; d <= last; d = fromDbDay(new Date(toDbDay(d).getTime() + 86_400_000))) {
      const m = markOf(single, d);
      if (m === 'present' || m === 'absent' || m === 'leave') totals[m] += 1;
    }
  }

  // The admin's list for the chosen day.
  const dayRows = manages
    ? people.map((p) => ({
        ...p,
        status: marked.get(`${p.id}:${selected}`) ?? null,
        leave: onLeave.get(`${p.id}:${selected}`) ?? null,
        mark: markOf(p.id, selected),
      }))
    : [];
  const remaining = dayRows.filter((r) => !r.status && r.leave !== 'APPROVED' && mayActOn(user, r)).length;

  return (
    <>
      <PageHeader
        title="Attendance"
        subtitle={manages
          ? 'Mark each person present or absent. Leave shows on the calendar once it is applied for.'
          : 'Your attendance as marked by the admin, with your leave.'}
      />

      {single && (
        <div className="mb-5 grid grid-cols-3 gap-3">
          <Stat label="Present" value={totals.present} tone="text-success" />
          <Stat label="Absent" value={totals.absent} tone="text-destructive" />
          <Stat label="On leave" value={totals.leave} tone="text-warning-foreground dark:text-warning" />
        </div>
      )}

      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" asChild>
            <Link href={monthHref(shiftMonth(month, -1))} aria-label="Previous month"><ChevronLeft /></Link>
          </Button>
          <h2 className="min-w-36 text-center text-sm font-semibold">{monthLabel(month)}</h2>
          <Button variant="outline" size="icon" asChild>
            <Link href={monthHref(shiftMonth(month, 1))} aria-label="Next month"><ChevronRight /></Link>
          </Button>
        </div>
        {manages && <PersonFilter people={people} month={month} person={person} />}
        <Legend />
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full table-fixed border-collapse" aria-label={`Attendance for ${monthLabel(month)}`}>
          <thead className="bg-muted/50">
            <tr>{WEEKDAYS.map((label) => (
              <th key={label} scope="col" className="border-b py-2 text-center text-xs font-medium text-muted-foreground">{label}</th>
            ))}</tr>
          </thead>
          <tbody>
            {days.filter((_, i) => i % 7 === 0).map((week, i) => (
              <tr key={week}>
                {days.slice(i * 7, i * 7 + 7).map((day) => {
                  if (!day.startsWith(month)) {
                    return (
                      <td key={day} className="border-b border-r p-0 align-top last:border-r-0">
                        <span className="block bg-muted/30 p-2 text-center text-xs text-muted-foreground sm:text-left">{Number(day.slice(-2))}</span>
                      </td>
                    );
                  }
                  const number = (
                    <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-sm tabular-nums ${day === today ? 'bg-primary font-semibold text-primary-foreground' : ''}`}>
                      {Number(day.slice(-2))}
                    </span>
                  );
                  const cellClass = 'flex min-h-16 flex-col items-center gap-1 p-1.5 sm:min-h-20 sm:items-start sm:p-2';

                  // One person: their mark for the day.
                  if (single) {
                    const m = markOf(single, day);
                    const body = (
                      <>
                        {number}
                        {m && <MarkChip mark={m} />}
                      </>
                    );
                    return (
                      <td key={day} className="border-b border-r p-0 align-top last:border-r-0">
                        {manages ? (
                          <Link href={`${monthHref(month)}&day=${day}`} scroll={false}
                            aria-current={day === selected ? 'true' : undefined}
                            aria-label={`${dayLabel(day, true)}${m ? `, ${DAY_MARK_LABELS[m]}` : ''}`}
                            className={`${cellClass} ${day === selected ? 'bg-primary/10 ring-1 ring-inset ring-primary' : 'hover:bg-muted/50'}`}>
                            {body}
                          </Link>
                        ) : (
                          <div className={cellClass} aria-label={`${dayLabel(day, true)}${m ? `, ${DAY_MARK_LABELS[m]}` : ''}`}>
                            {body}
                          </div>
                        )}
                      </td>
                    );
                  }

                  // Everyone: how many were present, absent and on leave.
                  const count = { present: 0, absent: 0, leave: 0 };
                  for (const p of people) {
                    const m = markOf(p.id, day);
                    if (m === 'present' || m === 'absent' || m === 'leave') count[m] += 1;
                  }
                  return (
                    <td key={day} className="border-b border-r p-0 align-top last:border-r-0">
                      <Link href={`${monthHref(month)}&day=${day}`} scroll={false}
                        aria-current={day === selected ? 'true' : undefined}
                        aria-label={`${dayLabel(day, true)}: ${count.present} present, ${count.absent} absent, ${count.leave} on leave`}
                        className={`${cellClass} ${day === selected ? 'bg-primary/10 ring-1 ring-inset ring-primary' : 'hover:bg-muted/50'}`}>
                        {number}
                        <div className="flex flex-wrap gap-1">
                          {count.present > 0 && <Badge variant="success" className="px-1 text-[10px] sm:text-xs">{count.present} P</Badge>}
                          {count.absent > 0 && <Badge variant="destructive" className="px-1 text-[10px] sm:text-xs">{count.absent} A</Badge>}
                          {count.leave > 0 && <Badge variant="warning" className="px-1 text-[10px] sm:text-xs">{count.leave} L</Badge>}
                        </div>
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {manages && (
        <Card className="mt-5">
          <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3">
            <CardTitle className="text-base">{dayLabel(selected, true)}</CardTitle>
            {selected <= today && <MarkRestButton day={selected} remaining={remaining} />}
          </CardHeader>
          <CardContent className="pt-0">
            {selected > today && (
              <p className="mb-3 text-sm text-muted-foreground">
                This day has not come yet. You can mark it on the day; leave already applied for shows below.
              </p>
            )}
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Employee</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="w-40">Status</TableHead>
                  {selected <= today && <TableHead className="w-56"><span className="sr-only">Mark</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {dayRows.length === 0 && <TableEmpty colSpan={4}>No one on the team yet.</TableEmpty>}
                {dayRows.filter((r) => !person || r.id === person).map((r) => (
                  <TableRow key={r.id}>
                    <TableCell data-label="Employee" className="font-medium">{r.name}</TableCell>
                    <TableCell data-label="Role" className="text-muted-foreground">{ROLE_LABELS[r.role]}</TableCell>
                    <TableCell data-label="Status">
                      {r.mark ? <MarkChip mark={r.mark} /> : <span className="text-sm text-muted-foreground">Not marked</span>}
                    </TableCell>
                    {selected <= today && (
                      <TableCell data-label="Mark">
                        {mayActOn(user, r) && (
                          <MarkButtons userId={r.id} name={r.name} day={selected} current={r.status} />
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function MarkChip({ mark }: { mark: DayMark }) {
  return (
    <Badge variant={MARK_STYLE[mark]} className="max-w-full whitespace-normal px-1.5 text-left text-[10px] leading-tight sm:text-xs">
      {DAY_MARK_LABELS[mark]}
    </Badge>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
        <p className="text-xs text-muted-foreground">days this month</p>
      </CardContent>
    </Card>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
      {(['present', 'absent', 'leave', 'leave-requested'] as DayMark[]).map((m) => (
        <MarkChip key={m} mark={m} />
      ))}
    </div>
  );
}
