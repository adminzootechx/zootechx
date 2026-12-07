import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LoginForm } from './login-form';
import { AuthFrame } from './auth-frame';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <AuthFrame title="Sign in" subtitle="Use your work email to reach your workspace.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}
