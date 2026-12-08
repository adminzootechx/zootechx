import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { can, scopeFilter } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { PasteProposalForm } from './paste-form';

export const metadata: Metadata = { title: 'New proposal' };

export default async function NewSowPage({
  searchParams,
}: {
  searchParams: Promise<{ lead?: string }>;
}) {
  const user = await requirePagePermission('sow', 'create');
  const { lead: fromLead } = await searchParams;

  /**
   * Leads first, because that is now where a proposal normally starts — the
   * client record is created by the signature, not before it. Clients stay
   * available for repeat work with someone who has already signed once.
   *
   * A lead that has already converted is left out: its client is the thing to
   * write against.
   */
  const [clients, leads] = await Promise.all([
    can(user, 'client', 'read') ? prisma.client.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }) : [],
    // Only leads this person can see.
    can(user, 'lead', 'read') ? prisma.lead.findMany({
      where: {
        deletedAt: null,
        convertedClientId: null,
        ...scopeFilter(user, 'lead'),
      },
      select: { id: true, name: true, company: true },
      orderBy: { updatedAt: 'desc' },
    }) : [],
  ]);

  return (
    <>
      <PageHeader
        title={user.role === 'SUPER_ADMIN' ? 'New proposal' : 'New scope of work'}
        subtitle={user.role === 'SUPER_ADMIN' ? undefined : 'It goes to the admin, who can edit it, accept it or reject it before it reaches the client.'}
      />
      <PasteProposalForm clients={clients} leads={leads} fromLeadId={fromLead} canPrice={user.role === 'SUPER_ADMIN'} />
    </>
  );
}
