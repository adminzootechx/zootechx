import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireAuth } from '@/lib/session';
import { PageHeader } from '@/components/layout/app-shell';
import { DASHBOARD_TITLES } from '@/components/layout/nav-config';
import {
  getAdminDashboard, getSalesDashboard, getDeveloperDashboard,
  getMarketingDashboard, getDepartmentPanels,
} from '@/lib/queries/dashboard';
import { AdminDashboard } from './admin-dashboard';
import { SalesDashboard } from './sales-dashboard';
import { DeveloperDashboard } from './developer-dashboard';
import { MarketingDashboard } from './marketing-dashboard';

export const metadata: Metadata = { title: 'Dashboard' };

/**
 * One route, six workspaces. The role decides which aggregate query runs, so a
 * sales user never triggers the org-wide finance rollup.
 */
export default async function DashboardPage() {
  const user = await requireAuth();
  // Accounts works only in invoices.
  if (user.role === 'ACCOUNTS') redirect('/invoices');
  const copy = DASHBOARD_TITLES[user.role];

  const admin = user.role === 'SUPER_ADMIN';
  // Both admin query sets start together; awaiting them one after the other
  // in the JSX doubled the wait.
  const [adminData, departments] = admin
    ? await Promise.all([getAdminDashboard(), getDepartmentPanels()])
    : [null, null];

  // Resolved here rather than in the browser: the dashboard is server-rendered,
  // and a clock read on both sides gives two different answers near the hour.
  // Asia/Kolkata, not the server's zone — the people reading this are in India.
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' })
      .format(new Date())
  );
  const greeting = `${
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  }, ${user.name.split(' ')[0]}`;

  return (
    <>
      {/* The admin dashboard opens with its own headline, which says something
          about the business rather than naming the screen. */}
      {!admin && <PageHeader title={copy.title} />}
      {adminData && departments && (
        <AdminDashboard
          data={adminData}
          departments={departments}
          role={user.role}
          grants={user.grants}
          greeting={greeting}
        />
      )}
      {user.role === 'SALES' && <SalesDashboard data={await getSalesDashboard(user)} />}
      {user.role === 'DEVELOPER' && <DeveloperDashboard data={await getDeveloperDashboard(user)} />}
      {user.role === 'MARKETING' && <MarketingDashboard data={await getMarketingDashboard(user)} />}
    </>
  );
}
