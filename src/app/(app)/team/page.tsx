import type { Metadata } from 'next';
import { UserCog } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { PageHeader } from '@/components/layout/app-shell';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { StatusBadge } from '@/components/ui/status-badge';
import { EmptyState } from '@/components/ui/empty-state';
import { can, assignableRoles } from '@/lib/rbac';
import { NewMemberDialog } from './new-member';
import { MemberRow, RemoveMemberButton } from './member-row';
import { formatDate } from '@/lib/utils';
import { matches, searchTerm } from '@/lib/search';
import { SearchBox } from '@/components/ui/search-box';

export const metadata: Metadata = { title: 'Team' };

export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requirePagePermission('user', 'read');
  const q = searchTerm((await searchParams).q);

  const users = await prisma.user.findMany({
    where: {
      deletedAt: null,
      // A Sub Admin cannot see or manage Super Admin accounts.
      ...(user.role === 'SUB_ADMIN' ? { role: { not: 'SUPER_ADMIN' } } : {}),
      ...(q ? { OR: [{ name: matches(q) }, { email: matches(q) }, { department: matches(q) }] } : {}),
    },
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
    include: {
      client: { select: { name: true } },
      _count: { select: { ownedLeads: true, tasksAssigned: true, grants: true } },
    },
  });

  const staff = users.filter((u) => u.role !== 'CLIENT');
  const portal = users.filter((u) => u.role === 'CLIENT');

  // A Sub admin may add people but not another Super admin, so the picker is
  // built from the same list the server action enforces.
  const mayAdd = can(user, 'user', 'create');
  const assignable = mayAdd ? assignableRoles(user.role) : [];

  // Mirrors the checks in updateTeamMemberAction / removeTeamMemberAction, so
  // a button is only offered where the server would accept it: never on your
  // own row, never on someone who outranks you.
  const outranks = assignableRoles(user.role);
  const staffRoles = outranks.filter((r): r is Exclude<typeof r, 'CLIENT'> => r !== 'CLIENT');
  const mayEdit = (u: { id: string; role: typeof user.role }) =>
    can(user, 'user', 'update') && u.id !== user.id && u.role !== 'CLIENT' && outranks.includes(u.role);
  const mayRemove = (u: { id: string; role: typeof user.role }) =>
    can(user, 'user', 'delete') && u.id !== user.id && outranks.includes(u.role);
  const clients = assignable.includes('CLIENT')
    ? await prisma.client.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      })
    : [];

  return (
    <>
      <PageHeader
        title="Team"
        subtitle="Roles determine what each person can see and do. Permissions are enforced server-side."
        action={
          mayAdd ? <NewMemberDialog assignable={assignable} clients={clients} /> : undefined
        }
      />

      <div className="mb-4">
        <SearchBox placeholder="Search name, email or department…" />
      </div>

      <Card className="mb-5">
        <CardContent className="p-4">
          <h2 className="mb-3 text-sm font-semibold">Staff</h2>
          {staff.length === 0 ? (
            <EmptyState icon={UserCog} title={q ? 'Nothing matches' : 'No staff accounts'} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Last sign-in</TableHead>
                  <TableHead>Extra grants</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map((u) => (
                  <MemberRow
                    key={u.id}
                    member={{
                      id: u.id, name: u.name, email: u.email, role: u.role,
                      department: u.department, phone: u.phone, status: u.status,
                      lastLogin: u.lastLoginAt ? formatDate(u.lastLoginAt) : 'Never',
                      grants: u._count.grants,
                    }}
                    canEdit={mayEdit(u)}
                    canRemove={mayRemove(u)}
                    assignable={staffRoles}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {portal.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <h2 className="mb-1 text-sm font-semibold">Client portal accounts</h2>
            <p className="mb-3 text-xs text-muted-foreground">
              These accounts can only reach /portal and only ever see their own company&apos;s data.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead>Last sign-in</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {portal.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell data-label="Name">
                      <p className="text-sm font-medium">{u.name}</p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </TableCell>
                    <TableCell data-label="Company">{u.client?.name ?? '—'}</TableCell>
                    <TableCell data-label="Last sign-in" className="text-muted-foreground">
                      {u.lastLoginAt ? formatDate(u.lastLoginAt) : 'Never'}
                    </TableCell>
                    <TableCell data-label="Status">
                      <StatusBadge status={u.status} />
                    </TableCell>
                    <TableCell data-label="Actions" className="text-right">
                      {mayRemove(u) && (
                        <RemoveMemberButton member={{ id: u.id, name: u.name, email: u.email }} />
                      )}
                    </TableCell>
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
