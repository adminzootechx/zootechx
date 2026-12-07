import type { Metadata } from 'next';
import Link from 'next/link';
import { forbidden } from 'next/navigation';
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
import { dayLabel, fromDbDay, indiaTime, mayActOn, toDbDay, workedLabel } from '@/lib/attendance';
import { staffOnly } from '@/lib/attendance-server';
import { CheckButtons, CorrectDialog, PersonFilter } from './controls';

export const metadata: Metadata = { title: 'Attendance' };

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; person?: string; day?: string }>;
}) {
  const user = await requirePagePermission('attendance', 'read');
  if (user.role === 'CLIENT') forbidden();

  // Seeing and fixing everyone's days go together; everyone else sees their own.
  const manages = can(user, 'attendance', 'update');
  const sp = await searchParams;
  const month = parseMonth(sp.month);
  const today = todayInIndia();

  const people = manages
    ? await prisma.user.findMany({
        where: { deletedAt: null, status: 'ACTIVE', role: staffOnly },
        select: { id: true, name: true, role: true },
        orderBy: { name: 'asc' },
      })
    : [];
  const person = manages && people.some((p) => p.id === sp.person) ? sp.person : undefined;

  const [mine, todays, onLeave, records] = await Promise.all([
    prisma.attendance.findUnique({
      where: { userId_day: { userId: user.id, day: toDbDay(today) } },
    }),
    manages ? prisma.attendance.findMany({ where: { day: toDbDay(today) } }) : [],
    manages
      ? prisma.leaveRequest.findMany({
          where: { status: 'APPROVED', fromDay: { lte: toDbDay(today) }, toDay: { gte: toDbDay(today) } },
          select: { userId: true },
        })
      : [],
    prisma.attendance.findMany({
      where: {
        ...(manages ? (person ? { userId: person } : {}) : { userId: user.id }),
        day: { gte: toDbDay(`${month}-01`), lt: toDbDay(`${shiftMonth(month, 1)}-01`) },
      },
      include: {
        user: { select: { id: true, name: true, role: true } },
        correctedBy: { select: { name: true } },
      },
      orderBy: [{ day: 'desc' }, { checkInAt: 'asc' }],
    }),
  ]);

  const monthHref = (m: string) => `/attendance?month=${m}${person ? `&person=${person}` : ''}`;
  const days = monthGrid(month);
  const byDay = new Map<string, typeof records>();
  for (const record of records) {
    const key = fromDbDay(record.day);
    const entries = byDay.get(key);
    if (entries) entries.push(record);
    else byDay.set(key, [record]);
  }
  const selected = sp.day?.startsWith(month) && days.includes(sp.day)
    ? sp.day
    : today.startsWith(month) ? today : (records.length ? fromDbDay(records[0].day) : `${month}-01`);
  const entries = byDay.get(selected) ?? [];
  const choices = people.filter((p) => mayActOn(user, p)).map((p) => ({ id: p.id, name: p.name }));

  return (
    <>
      <PageHeader
        title="Attendance"
      />

      <Card className="mb-5">
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">Today · {dayLabel(today, true)}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {!mine
                ? 'You have not checked in yet.'
                : mine.checkOutAt
                  ? `In ${indiaTime(mine.checkInAt)} · Out ${indiaTime(mine.checkOutAt)} · ${workedLabel(mine.checkInAt, mine.checkOutAt)}`
                  : `Checked in at ${indiaTime(mine.checkInAt)}.`}
            </p>
          </div>
          <CheckButtons state={!mine ? 'out' : mine.checkOutAt ? 'done' : 'in'} />
        </CardContent>
      </Card>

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
        {manages && (
          <>
            <PersonFilter people={people} month={month} person={person} />
            <div className="sm:ml-auto">
              <CorrectDialog people={choices} today={today} />
            </div>
          </>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full table-fixed border-collapse" aria-label={`Attendance for ${monthLabel(month)}`}>
          <thead className="bg-muted/50">
            <tr>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(label => (
              <th key={label} scope="col" className="border-b py-2 text-center text-xs font-medium text-muted-foreground">{label}</th>
            ))}</tr>
          </thead>
          <tbody>
            {days.filter((_, i) => i % 7 === 0).map((week, i) => (
              <tr key={week}>
                {days.slice(i * 7, i * 7 + 7).map(day => {
                  const count = byDay.get(day)?.length ?? 0;
                  return (
                    <td key={day} className="border-b border-r p-0 align-top last:border-r-0">
                      {day.startsWith(month) ? (
                        <Link href={`${monthHref(month)}&day=${day}`} scroll={false}
                          aria-label={`${dayLabel(day, true)}, ${count} attendance records${day === today ? ', today' : ''}`}
                          aria-current={day === selected ? 'true' : undefined}
                          className={`flex min-h-16 flex-col items-center gap-1 p-1.5 focus-visible:outline-offset-[-3px] sm:min-h-20 sm:items-start sm:p-2 ${day === selected ? 'bg-primary/10 ring-1 ring-inset ring-primary' : 'hover:bg-muted/50'}`}>
                          <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-sm tabular-nums ${day === today ? 'bg-primary font-semibold text-primary-foreground' : ''}`}>{Number(day.slice(-2))}</span>
                          {count > 0 && <span className="rounded bg-secondary px-1 text-xs text-secondary-foreground">{count}<span className="hidden sm:inline"> {count === 1 ? 'entry' : 'entries'}</span></span>}
                        </Link>
                      ) : <span className="block bg-muted/30 p-2 text-center text-xs text-muted-foreground sm:text-left">{Number(day.slice(-2))}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="mb-2 mt-5 text-base font-semibold">{dayLabel(selected, true)}</h3>
      <div className="sm:rounded-xl sm:border sm:bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-44">Date</TableHead>
              {manages && <TableHead>Employee</TableHead>}
              <TableHead className="w-28">Check in</TableHead>
              <TableHead className="w-28">Check out</TableHead>
              <TableHead className="w-32">Hours</TableHead>
              <TableHead>Note</TableHead>
              {manages && <TableHead className="w-20"><span className="sr-only">Actions</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.length === 0 && (
              <TableEmpty colSpan={manages ? 7 : 5}>No attendance recorded for this day.</TableEmpty>
            )}
            {entries.map((r) => {
              const day = fromDbDay(r.day);
              return (
                <TableRow key={r.id}>
                  <TableCell data-label="Date">{dayLabel(day, true)}</TableCell>
                  {manages && (
                    <TableCell data-label="Employee" className="font-medium">{r.user.name}</TableCell>
                  )}
                  <TableCell data-label="Check in" className="tabular">{indiaTime(r.checkInAt)}</TableCell>
                  <TableCell data-label="Check out" className="tabular">
                    {r.checkOutAt
                      ? indiaTime(r.checkOutAt)
                      : day < today
                        ? <Badge variant="destructive">Missing</Badge>
                        : '—'}
                  </TableCell>
                  <TableCell data-label="Hours" className="tabular">{workedLabel(r.checkInAt, r.checkOutAt)}</TableCell>
                  <TableCell data-label="Note" className="text-xs text-muted-foreground">
                    {r.note ? `${r.note}${r.correctedBy ? ` — ${r.correctedBy.name}` : ''}` : '—'}
                  </TableCell>
                  {manages && (
                    <TableCell data-label="Actions">
                      {mayActOn(user, r.user) && (
                        <CorrectDialog
                          people={choices}
                          today={today}
                          record={{
                            userId: r.user.id,
                            name: r.user.name,
                            day,
                            checkIn: indiaTime(r.checkInAt),
                            checkOut: r.checkOutAt ? indiaTime(r.checkOutAt) : '',
                          }}
                        />
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {manages && (
        <Card className="mt-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Team today</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Employee</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="w-28">Check in</TableHead>
                  <TableHead className="w-28">Check out</TableHead>
                  <TableHead className="w-36">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {people.map((p) => {
                  const record = todays.find((r) => r.userId === p.id);
                  const away = onLeave.some((l) => l.userId === p.id);
                  return (
                    <TableRow key={p.id}>
                      <TableCell data-label="Employee" className="font-medium">{p.name}</TableCell>
                      <TableCell data-label="Role" className="text-muted-foreground">{ROLE_LABELS[p.role]}</TableCell>
                      <TableCell data-label="Check in" className="tabular">
                        {record ? indiaTime(record.checkInAt) : '—'}
                      </TableCell>
                      <TableCell data-label="Check out" className="tabular">
                        {record?.checkOutAt ? indiaTime(record.checkOutAt) : '—'}
                      </TableCell>
                      <TableCell data-label="Status">
                        {record
                          ? record.checkOutAt
                            ? <Badge variant="muted">Left for the day</Badge>
                            : <Badge variant="success">Working</Badge>
                          : away
                            ? <Badge variant="warning">On leave</Badge>
                            : <Badge variant="outline">Not checked in</Badge>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

    </>
  );
}
