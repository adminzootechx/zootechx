import type { Metadata } from 'next';
import { AuthFrame } from '../auth-frame';
import { ForgotForm } from './forgot-form';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPage() {
  return (
    <AuthFrame title="Forgot password" subtitle="We'll email you a link to choose a new one.">
      <ForgotForm />
    </AuthFrame>
  );
}
