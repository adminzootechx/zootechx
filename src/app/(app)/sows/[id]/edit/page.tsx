import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { scopeFilter } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { Button } from '@/components/ui/button';
import { editorText, isSowEditable } from '@/lib/sow/edit';
import { sowSections } from '@/lib/sow/render-signed';
import { cleanInline } from '@/lib/sow/format';
import { EditForm } from './edit-form';

export const metadata: Metadata = { title: 'Edit proposal' };

export default async function EditSowPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission('sow', 'update');
  const { id } = await params;

  const sow = await prisma.sow.findFirst({
    where: { id, ...scopeFilter(user, 'sow') },
    include: {
      signature: { select: { id: true } },
      shareLinks: { where: { revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } },
    },
  });
  if (!sow) notFound();
  if (!isSowEditable(sow)) redirect(`/sows/${sow.id}`);

  return (
    <>
      <Button variant="ghost" size="sm" className="-ml-2 mb-3" asChild>
        <Link href={`/sows/${sow.id}`}>
          <ArrowLeft />
          {sow.number}
        </Link>
      </Button>
      <PageHeader
        title="Edit proposal"
      />
      <EditForm
        sowId={sow.id}
        initial={{
          title: cleanInline(sow.title),
          value: Number(sow.value).toString(),
          currency: sow.currency,
          text: editorText(sow.sourceText, sowSections(sow)),
        }}
        hasActiveLink={sow.shareLinks.length > 0}
        canPrice={user.role === 'SUPER_ADMIN'}
      />
    </>
  );
}
