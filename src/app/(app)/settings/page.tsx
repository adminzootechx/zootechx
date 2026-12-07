import type { Metadata } from 'next';
import { requirePagePermission } from '@/lib/session';
import { getCompanyProfile } from '@/lib/billing/invoice-service';
import { PageHeader } from '@/components/layout/app-shell';
import { SettingsForm } from './settings-form';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
  await requirePagePermission('settings', 'read');
  const company = await getCompanyProfile();

  return (
    <>
      <PageHeader
        title="Settings"
      />
      <SettingsForm
        company={{
          ...company,
          defaultGstRate: Number(company.defaultGstRate),
          defaultTdsRate: Number(company.defaultTdsRate),
          updatedAt: company.updatedAt.toISOString(),
        }}
      />
    </>
  );
}
