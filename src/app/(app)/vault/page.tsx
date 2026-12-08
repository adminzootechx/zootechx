import type { Prisma } from '@prisma/client';
import type { Metadata } from 'next';
import { KeyRound } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { matches, searchTerm } from '@/lib/search';
import { SearchBox } from '@/components/ui/search-box';
import { can, canRevealCredential, VAULT_GRANTABLE_ROLES } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { VaultList } from './vault-list';
import { NewCredentialDialog } from './new-credential';

export const metadata: Metadata = { title: 'Vault' };

export default async function VaultPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requirePagePermission('credential', 'read');
  const q = searchTerm((await searchParams).q);

  // Secret material is deliberately excluded from this query — it only ever
  // leaves the database through revealSecretAction, one record at a time.
  const all = await prisma.credential.findMany({
    where: {
      deletedAt: null,
      // The labels around a secret, never the secret: that column is
      // ciphertext and is not even selected here.
      ...(q ? {
        OR: [
          { name: matches(q) }, { description: matches(q) },
          { username: matches(q) }, { url: matches(q) },
        ],
      } : {}),
    },
    orderBy: [{ sensitivity: 'desc' }, { name: 'asc' }],
    select: {
      id: true, name: true, category: true,
      environment: true, username: true, url: true, sensitivity: true,
      expiresAt: true,
    },
  });

  // Everyone but an admin sees only the secrets they have been given.
  const credentials = all.filter((c) => canRevealCredential(user, c.id));

  // Only whoever manages access needs the staff list and the grants.
  const canManage = can(user, 'credential', 'assign');
  const [staff, grants] = canManage
    ? await Promise.all([
        prisma.user.findMany({
          where: { deletedAt: null, status: 'ACTIVE', role: { in: VAULT_GRANTABLE_ROLES } },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, role: true },
        }),
        prisma.permissionGrant.findMany({
          where: {
            resource: 'credential', action: 'reveal',
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          select: { userId: true, resourceId: true },
        }),
      ])
    : [[], []];

  const canCreate = can(user, 'credential', 'create');

  return (
    <>
      <PageHeader
        title="Vault"
        action={canCreate ? <NewCredentialDialog /> : undefined}
      />

      <div className="mb-4">
        <SearchBox placeholder="Search name, username or URL…" />
      </div>

      {credentials.length === 0 ? (
        <Card>
          <EmptyState
            icon={KeyRound}
            title={q ? 'Nothing matches' : canCreate ? 'Vault is empty' : 'No secrets shared with you'}
            description={q ? 'Try a different search.' : canCreate ? undefined : 'Ask a Super Admin for access to the logins you need.'}
            action={!q && canCreate ? <NewCredentialDialog /> : undefined}
          />
        </Card>
      ) : (
        <VaultList
          credentials={credentials.map((c) => ({
            ...c,
            expiresAt: c.expiresAt?.toISOString() ?? null,
            canReveal: canRevealCredential(user, c.id),
            grantedUserIds: grants.filter((g) => g.resourceId === c.id).map((g) => g.userId),
          }))}
          staff={staff}
          canManage={canManage}
          canEdit={can(user, 'credential', 'update')}
          canDelete={can(user, 'credential', 'delete')}
          email={user.email ?? ''}
        />
      )}
    </>
  );
}
