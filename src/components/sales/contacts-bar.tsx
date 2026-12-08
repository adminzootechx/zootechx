import Link from 'next/link';
import { Building2, Users } from 'lucide-react';
import { prisma } from '@/lib/db';
import { can, scopeFilter, type Actor } from '@/lib/rbac';
import { cn } from '@/lib/utils';
import type { Prisma } from '@prisma/client';
import { OPEN_LEAD_STATUSES } from '@/lib/lead-stages';

/**
 * Leads and Clients are one section: the same companies, before and after they
 * say yes. This is the switch between the two lists. Someone allowed to see
 * only one of them gets no switch at all.
 *
 * `children` sits on the same row, for the controls of the list being shown.
 */
export async function ContactsBar({
  user, active, children,
}: {
  user: Actor;
  active: 'leads' | 'clients';
  children?: React.ReactNode;
}) {
  const both = can(user, 'lead', 'read') && can(user, 'client', 'read');

  const [leadCount, clientCount] = both
    ? await Promise.all([
        prisma.lead.count({
          // Open leads only, as the board shows: a converted lead is a client now.
          where: {
            deletedAt: null,
            status: { in: [...OPEN_LEAD_STATUSES] },
            ...(scopeFilter(user, 'lead') as Prisma.LeadWhereInput),
          },
        }),
        prisma.client.count({ where: { deletedAt: null } }),
      ])
    : [0, 0];

  if (!both && !children) return null;

  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      {both ? (
        <nav aria-label="Leads and clients" className="grid grid-cols-2 gap-1 rounded-xl border bg-muted/40 p-1 sm:flex">
          {([
            ['leads', '/leads', 'Leads', leadCount, Users],
            ['clients', '/clients', 'Clients', clientCount, Building2],
          ] as const).map(([key, href, label, count, Icon]) => (
            <Link
              key={key}
              href={href}
              aria-current={active === key ? 'page' : undefined}
              className={cn(
                'inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2 text-sm font-medium transition-colors',
                active === key
                  ? 'bg-background shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                {count}
              </span>
            </Link>
          ))}
        </nav>
      ) : <span />}
      {children && <div className="flex justify-end">{children}</div>}
    </div>
  );
}
