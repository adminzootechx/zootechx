import type { Metadata } from 'next';
import { forbidden } from 'next/navigation';
import { requireAuth } from '@/lib/session';
import { prisma } from '@/lib/db';
import { MODULES, PANEL_ROLES, roleHasModule } from '@/lib/modules';
import { ROLE_LABELS } from '@/lib/rbac';
import { PageHeader } from '@/components/layout/app-shell';
import { AccessGrid } from './access-grid';

export const metadata: Metadata = { title: 'Admin panel' };

export default async function AdminPanelPage() {
  const user = await requireAuth();
  if (user.role !== 'SUPER_ADMIN') forbidden();

  const rows = await prisma.roleModuleAccess.findMany();
  const saved = new Map(rows.map((r) => [`${r.role}:${r.module}`, r.enabled]));

  return (
    <>
      <PageHeader
        title="Admin panel"
        subtitle="Choose which modules each role can use. Turning a module off hides it and blocks it on the server. Modules marked “Extra” are not part of the role by default; turning one on gives that role the module’s standard access."
      />
      <AccessGrid
        roles={PANEL_ROLES.map((r) => ({ role: r, label: ROLE_LABELS[r] }))}
        modules={MODULES.map((m) => ({
          key: m.key,
          label: m.label,
          cells: PANEL_ROLES.map((r) => {
            const byDefault = roleHasModule(r, m);
            // Nothing saved means the role's default.
            return { role: r, byDefault, enabled: saved.get(`${r}:${m.key}`) ?? byDefault };
          }),
        }))}
      />
    </>
  );
}
