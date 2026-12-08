import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { can } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Pagination } from '@/components/ui/pagination';
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { LEAVE_TYPES, dayCount, dayLabel, fromDbDay, mayActOn } from '@/lib/attendance';
import { todayInIndia } from '@/lib/todo';
import { paginate, pageCount } from '@/lib/utils';
import { ApplyLeave, CancelLeave, DecideLeave } from './controls';

export const metadata: Metadata = { title: 'Leave' };

const STATUS: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  PENDING: { label: 'Waiting', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'destructive' },
  CANCELLED: { label: 'Withdrawn', variant: 'muted' },
};

export default async function LeavePage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const user = await requirePagePermission('leave', 'read');

  const approves = can(user, 'leave', 'approve');
  const { skip, take, page } = paginate((await searchParams).page);
  // Everyone's requests for someone who decides them; otherwise only your own.
  const where = approves ? {} : { userId: user.id };
  const include = {
    user: { select: { id: true, name: true, role: true } },
    decidedBy: { select: { name: true } },
  } as const;

  const [waiting, requests, total] = await Promise.all([
    approves
      ? prisma.leaveRequest.findMany({
          where: { status: 'PENDING' }, include, orderBy: { fromDay: 'asc' },
        })
      : [],
    prisma.leaveRequest.findMany({ where, include, orderBy: { createdAt: 'desc' }, skip, take }),
    prisma.leaveRequest.count({ where }),
  ]);

  const dates = (r: { fromDay: Date; toDay: Date }) => {
    const from = fromDbDay(r.fromDay);
    const to = fromDbDay(r.toDay);
    return from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`;
  };
  const days = (r: { fromDay: Date; toDay: Date }) => dayCount(fromDbDay(r.fromDay), fromDbDay(r.toDay));

  return (
    <>
      <PageHeader
        title="Leave"
        // Admins decide leave; they do not apply for it.
        action={user.role === 'SUPER_ADMIN' ? undefined : <ApplyLeave today={todayInIndia()} />}
      />

      {approves && (
        <Card className="mb-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Waiting for a decision ({waiting.length})</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {waiting.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Nothing is waiting.</p>
            ) : (
              <ul className="divide-y">
                {waiting.map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        {r.user.name} · {LEAVE_TYPES[r.type]}
                      </p>
                      <p className="text-sm">{dates(r)} · {days(r)} day{days(r) === 1 ? '' : 's'}</p>
                      <p className="break-words text-xs text-muted-foreground">{r.reason}</p>
                    </div>
                    {mayActOn(user, r.user) ? (
                      <DecideLeave id={r.id} name={r.user.name} />
                    ) : (
                      <p className="text-xs text-muted-foreground">A Super admin decides this one.</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <h2 className="mb-2 text-sm font-semibold">{approves ? 'All requests' : 'Your requests'}</h2>
      <div className="sm:rounded-xl sm:border sm:bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {approves && <TableHead>Employee</TableHead>}
              <TableHead className="w-32">Type</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead className="w-16">Days</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead className="w-44">Status</TableHead>
              <TableHead className="w-24"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {requests.length === 0 && (
              <TableEmpty colSpan={approves ? 7 : 6}>No leave requests yet.</TableEmpty>
            )}
            {requests.map((r) => (
              <TableRow key={r.id}>
                {approves && <TableCell data-label="Employee" className="font-medium">{r.user.name}</TableCell>}
                <TableCell data-label="Type">{LEAVE_TYPES[r.type]}</TableCell>
                <TableCell data-label="Dates">{dates(r)}</TableCell>
                <TableCell data-label="Days" className="tabular">{days(r)}</TableCell>
                <TableCell data-label="Reason" className="break-words text-muted-foreground">{r.reason}</TableCell>
                <TableCell data-label="Status">
                  <div className="text-right sm:text-left">
                    <Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>
                    {r.decidedBy && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        by {r.decidedBy.name}{r.decisionNote ? `: ${r.decisionNote}` : ''}
                      </p>
                    )}
                  </div>
                </TableCell>
                <TableCell data-label="Actions">
                  {r.status === 'PENDING' && r.userId === user.id && <CancelLeave id={r.id} />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {total > 0 && (
        <div className="mt-4">
          <Pagination page={page} pageCount={pageCount(total)} total={total} />
        </div>
      )}
    </>
  );
}
