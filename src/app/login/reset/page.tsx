import type { Metadata } from 'next';
import { AuthFrame } from '../auth-frame';
import { ResetForm } from './reset-form';

export const metadata: Metadata = { title: 'Choose a new password' };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthFrame title="Choose a new password">
      <ResetForm token={token ?? ''} />
    </AuthFrame>
  );
}
