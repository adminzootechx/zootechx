import { cleanInline } from '@/lib/sow/format';
import type { Metadata } from 'next';
import type { Prisma } from '@prisma/client';
import Link from 'next/link';
import { ScrollText } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { scopeFilter } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { Card, CardContent } from '@/components/ui/card';
import { ClickableRow } from '@/components/ui/clickable-row';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { StatusBadge } from '@/components/ui/status-badge';
import { Badge } from '@/components/ui/badge';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import Link2 from 'next/link';
import { formatMoney } from '@/lib/billing/money';
import { formatDate, paginate, pageCount } from '@/lib/utils';
import { sowParty } from '@/lib/sow/party';
import { matches, searchTerm } from '@/lib/search';
import { SearchBox } from '@/components/ui/search-box';

export const metadata: Metadata = { title: 'Proposals' };

export default async function SowsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  const user = await requirePagePermission('sow', 'read');
  const params = await searchParams;
  const { skip, take, page } = paginate(params.page);
  const q = searchTerm(params.q);
  const where: Prisma.SowWhereInput = {
    AND: [
      scopeFilter(user, 'sow') as Prisma.SowWhereInput,
      q ? {
        OR: [
          { number: matches(q) }, { title: matches(q) },
          { client: { name: matches(q) } },
          { lead: { name: matches(q) } }, { lead: { company: matches(q) } },
        ],
      } : {},
    ],
  };

  const [sows, total] = await Promise.all([
    prisma.sow.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      include: {
        lead: true, client: { select: { name: true } },
        signature: { select: { signerName: true, signedAt: true } },
        _count: { select: { shareLinks: { where: { revokedAt: null } } } },
      },
    }),
    prisma.sow.count({ where }),
  ]);

  return (
    <>
      <PageHeader
        title="Proposals"
        action={
          <Button asChild>
            <Link2 href="/sows/new">
              <Plus />
              New proposal
            </Link2>
          </Button>
        }
      />

      <Card>
        <CardContent className="p-4">
          <div className="mb-4">
            <SearchBox placeholder="Search number, title or client…" />
          </div>
          {sows.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title={q ? 'Nothing matches' : 'No proposals yet'}
              description={q
                ? 'Try a different search.'
                : 'Write up what you will do and what it costs, then send it for signature.'}
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Number</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Client</TableHead>
                    <TableHead className="text-right">Value</TableHead>
                    <TableHead>Signed</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sows.map((sow) => (
                    <ClickableRow key={sow.id} href={`/sows/${sow.id}`}>
                      <TableCell data-label="Number">
                        <Link href={`/sows/${sow.id}`} className="font-medium hover:underline">
                          {sow.number}
                        </Link>
                      </TableCell>
                      <TableCell data-label="Title" className="max-w-[240px] truncate">
                        {cleanInline(sow.title)}
                      </TableCell>
                      <TableCell data-label="Client" className="text-muted-foreground">
                        {sowParty(sow).name}
                      </TableCell>
                      <TableCell data-label="Value" className="text-right font-medium tabular">
                        {formatMoney(sow.value.toString(), sow.currency)}
                      </TableCell>
                      <TableCell data-label="Signed" className="text-sm text-muted-foreground">
                        {sow.signature
                          ? `${sow.signature.signerName} · ${formatDate(sow.signature.signedAt)}`
                          : '—'}
                      </TableCell>
                      <TableCell data-label="Status">
                        <StatusBadge status={sow.status} />
                        {sow.reviewStatus === 'PENDING' && <Badge variant="warning" className="ml-1">To review</Badge>}
                        {sow.reviewStatus === 'REJECTED' && <Badge variant="destructive" className="ml-1">Rejected</Badge>}
                      </TableCell>
                    </ClickableRow>
                  ))}
                </TableBody>
              </Table>

              <Pagination page={page} pageCount={pageCount(total)} total={total} />
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
