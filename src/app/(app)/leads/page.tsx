import type { Metadata } from 'next';
import Link from 'next/link';
import { Users } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { scopeFilter, can } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { ContactsBar } from '@/components/sales/contacts-bar';
import { Card, CardContent } from '@/components/ui/card';
import { ClickableRow } from '@/components/ui/clickable-row';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { StatusBadge } from '@/components/ui/status-badge';
import { Badge } from '@/components/ui/badge';
import { ChatbotTag, isChatbotLead } from '@/components/sales/chatbot-tag';
import { Pagination } from '@/components/ui/pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { formatMoney } from '@/lib/billing/money';
import { relativeTime, paginate, pageCount } from '@/lib/utils';
import { LeadFilters, LeadViewToggle } from './filters';
import { LeadBoard, type BoardLead } from './board';
import { NewLeadDialog } from './new-lead';
import type { LeadStatus, Prisma } from '@prisma/client';
import { LEAD_STAGES } from '@/lib/lead-stages';

export const metadata: Metadata = { title: 'Leads' };

/**
 * The board shows the whole pipeline at once rather than a page of it, but not
 * without limit: a column holding a thousand cards helps nobody, and every one
 * of them carries drag handlers.
 */
const BOARD_LIMIT = 300;

const STATUSES: LeadStatus[] = [...LEAD_STAGES, 'WON'];

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; status?: string; q?: string; new?: string; view?: string }>;
}) {
  const user = await requirePagePermission('lead', 'read');
  const params = await searchParams;
  const { skip, take, page } = paginate(params.page);

  const where: Prisma.LeadWhereInput = {
    deletedAt: null,
    ...scopeFilter(user, 'lead'),
    // Converted leads are clients now; the board shows only leads in play.
    ...(params.view !== 'table' ? { status: { in: [...LEAD_STAGES] } } : {}),
    ...(params.status && STATUSES.includes(params.status as LeadStatus)
      ? { status: params.status as LeadStatus }
      : {}),
    ...(params.q
      ? {
          OR: [
            { name: { contains: params.q, mode: 'insensitive' } },
            { company: { contains: params.q, mode: 'insensitive' } },
            { email: { contains: params.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  // The board is the default view.
  const board = params.view !== 'table';

  const [leads, total, owners] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }],
      skip: board ? 0 : skip,
      take: board ? BOARD_LIMIT : take,
      include: { owner: { select: { name: true } } },
    }),
    prisma.lead.count({ where }),
    can(user, 'lead', 'assign')
      ? prisma.user.findMany({
          where: { role: { in: ['SALES', 'SUPER_ADMIN'] }, status: 'ACTIVE' },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader
        title={can(user, 'client', 'read') ? 'Leads & Clients' : 'Leads'}
        action={
          can(user, 'lead', 'create')
            ? <NewLeadDialog owners={owners} autoOpen={params.new === '1'} />
            : undefined
        }
      />

      <ContactsBar user={user} active="leads">
        <LeadViewToggle />
      </ContactsBar>

      {board ? (
        <LeadBoard
          canUpdate={can(user, 'lead', 'update')}
          leads={leads.map(
            (lead): BoardLead => ({
              id: lead.id,
              name: lead.name,
              company: lead.company,
              status: lead.status,
              ownerName: lead.owner?.name ?? null,
              // Decimal and Date do not survive the boundary to a client
              // component, so they cross as strings.
              estimatedValue: lead.estimatedValue?.toString() ?? null,
              currency: lead.currency,
              nextFollowUpAt: lead.nextFollowUpAt?.toISOString() ?? null,
              converted: Boolean(lead.convertedClientId),
              fromChatbot: isChatbotLead(lead),
            })
          )}
        />
      ) : (
      <Card>
        <CardContent className="p-4">
          <LeadFilters />

          {leads.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No leads found"
              description={
                params.q || params.status
                  ? 'Try clearing the filters.'
                  : 'Add your first lead to start tracking the pipeline.'
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead className="text-right">Value</TableHead>
                    <TableHead>Next follow-up</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.map((lead) => {
                    const overdue = lead.nextFollowUpAt && lead.nextFollowUpAt < new Date();
                    return (
                      <ClickableRow key={lead.id} href={`/leads/${lead.id}`}>
                        <TableCell data-label="Name">
                          {/* One block, so on a phone the email sits under the
                              name instead of beside it. */}
                          <div className="min-w-0 text-right sm:text-left">
                            <Link href={`/leads/${lead.id}`} className="font-medium hover:underline">
                              {lead.name}
                            </Link>
                            {lead.email && (
                              <p className="truncate text-xs text-muted-foreground">{lead.email}</p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell data-label="Company" className="sm:max-w-[160px] sm:truncate">
                          {lead.company ?? '—'}
                        </TableCell>
                        <TableCell data-label="Source">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <Badge variant="muted">{lead.source.replace(/_/g, ' ')}</Badge>
                            {isChatbotLead(lead) && <ChatbotTag />}
                          </span>
                        </TableCell>
                        <TableCell data-label="Owner" className="text-muted-foreground">
                          {lead.owner?.name ?? 'Unassigned'}
                        </TableCell>
                        <TableCell data-label="Value" className="text-right tabular">
                          {lead.estimatedValue
                            ? formatMoney(lead.estimatedValue.toString(), lead.currency, { compact: true })
                            : '—'}
                        </TableCell>
                        <TableCell data-label="Next follow-up">
                          {lead.nextFollowUpAt ? (
                            <span className={overdue ? 'text-sm font-medium text-destructive' : 'text-sm text-muted-foreground'}>
                              {relativeTime(lead.nextFollowUpAt)}
                            </span>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell data-label="Status">
                          <StatusBadge status={lead.status} />
                        </TableCell>
                      </ClickableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <Pagination page={page} pageCount={pageCount(total)} total={total} />
            </>
          )}
        </CardContent>
      </Card>
      )}
    </>
  );
}
