import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { PageHeader } from '@/components/layout/app-shell';
import { PasteProposalForm } from './paste-form';

export const metadata: Metadata = { title: 'New proposal' };

export default async function NewSowPage({
  searchParams,
}: {
  searchParams: Promise<{ lead?: string }>;
}) {
  await requirePagePermission('sow', 'create');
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
    prisma.client.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
    prisma.lead.findMany({
      where: {
        deletedAt: null,
        convertedClientId: null,
        status: { notIn: ['LOST', 'DORMANT'] },
      },
      select: { id: true, name: true, company: true },
      orderBy: { updatedAt: 'desc' },
    }),
  ]);

  return (
    <>
      <PageHeader
        title="New proposal"
        subtitle="Paste your write-up and it will be laid out on the ZootechX letterhead."
      />
      <PasteProposalForm clients={clients} leads={leads} fromLeadId={fromLead} />
    </>
  );
}
