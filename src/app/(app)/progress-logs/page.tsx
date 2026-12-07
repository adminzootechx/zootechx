import type { Prisma } from '@prisma/client';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ClipboardList, Plus } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { matches, searchTerm } from '@/lib/search';
import { SearchBox } from '@/components/ui/search-box';
import { scopeFilter, can } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { Card } from '@/components/ui/card';
import { ClickableRow } from '@/components/ui/clickable-row';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { Pagination } from '@/components/ui/pagination';
import { formatDate, paginate, pageCount } from '@/lib/utils';

export const metadata: Metadata = { title: 'Progress logs' };

export default async function ProgressLogsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  const user = await requirePagePermission('progresslog', 'read');
  const params = await searchParams;
  const { skip, take, page } = paginate(params.page);
  const q = searchTerm(params.q);
  const where: Prisma.ProgressLogWhereInput = {
    AND: [
      scopeFilter(user, 'progresslog') as Prisma.ProgressLogWhereInput,
      q ? {
        OR: [
          { summary: matches(q) }, { blockers: matches(q) }, { nextSteps: matches(q) },
          { project: { name: matches(q) } }, { author: { name: matches(q) } },
        ],
      } : {},
    ],
  };

  const [logs, total] = await Promise.all([
    prisma.progressLog.findMany({
      where,
      orderBy: { logDate: 'desc' },
      skip,
      take,
      include: {
        project: { select: { id: true, name: true } },
        author: { select: { name: true } },
      },
    }),
    prisma.progressLog.count({ where }),
  ]);

  return (
    <>
      <PageHeader
        title="Progress logs"
        action={
          can(user, 'progresslog', 'create') ? (
            <Button asChild>
              <Link href="/progress-logs/new">
                <Plus />
                Log progress
              </Link>
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4">
        <SearchBox placeholder="Search what was done, project or person…" />
      </div>

      {logs.length === 0 ? (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title={q ? 'Nothing matches' : 'No progress logs'}
            description={q
              ? 'Try a different search.'
              : 'Daily logs feed project profitability and the client-facing timeline.'}
          />
        </Card>
      ) : (
        <>
          <div className="sm:rounded-xl sm:border sm:bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-40">Employee</TableHead>
                  <TableHead className="w-48">Project</TableHead>
                  <TableHead>Work completed</TableHead>
                  <TableHead className="w-32">Date</TableHead>
                  <TableHead className="w-32 text-right">Hours worked</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => (
                  <ClickableRow key={log.id} href={`/projects/${log.project.id}`} className="align-top">
                    <TableCell data-label="Employee" className="font-medium sm:align-top">
                      {log.author.name}
                    </TableCell>
                    <TableCell data-label="Project" className="sm:align-top">
                      <Link href={`/projects/${log.project.id}`} className="hover:underline">
                        {log.project.name}
                      </Link>
                    </TableCell>
                    <TableCell data-label="Work completed" className="sm:align-top">
                      <div className="min-w-0 space-y-1 text-right sm:text-left">
                        <p className="whitespace-pre-line break-words">{log.summary}</p>
                        {log.blockers && (
                          <p className="text-xs text-destructive">Blocked: {log.blockers}</p>
                        )}
                        {log.nextSteps && (
                          <p className="text-xs text-muted-foreground">Next: {log.nextSteps}</p>
                        )}
                        {log.clientVisible && <Badge variant="success">Shared with client</Badge>}
                      </div>
                    </TableCell>
                    <TableCell data-label="Date" className="whitespace-nowrap sm:align-top">
                      {formatDate(log.logDate)}
                    </TableCell>
                    <TableCell data-label="Hours worked" className="tabular sm:text-right sm:align-top">
                      {Number(log.hoursSpent)} h
                    </TableCell>
                  </ClickableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="mt-4">
            <Pagination page={page} pageCount={pageCount(total)} total={total} />
          </div>
        </>
      )}
    </>
  );
}
