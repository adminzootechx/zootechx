'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { AlertCircle, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';

const DEMO_ACCOUNTS = [
  { label: 'Super Admin', email: 'admin@xcc.test' },
  { label: 'Sales', email: 'sales@xcc.test' },
  { label: 'Developer', email: 'dev@xcc.test' },
  { label: 'Marketing', email: 'marketing@xcc.test' },
];

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const callbackUrl = params.get('callbackUrl');
  // Set by /api/auth/invalidate when a session was terminated server-side —
  // the account was suspended, deleted, or the database was reseeded.
  const expired = params.get('expired') === '1';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const res = await signIn('credentials', {
      email, password, remember: String(remember), redirect: false,
    });

    if (res?.error) {
      // A bad password, a lockout and a suspension arrive as CredentialsSignin
      // with a code; anything else is the server failing, not the account.
      setError(
        res.code === 'locked'
          ? 'Too many failed attempts on this account. Wait 15 minutes and try again.'
          : res.code === 'suspended'
            ? 'This account is suspended. Ask an administrator to reactivate it.'
            : res.error === 'CredentialsSignin'
              ? 'That email and password combination did not work.'
              : 'Sign-in is unavailable right now. Try again in a minute.'
      );
      setLoading(false);
      return;
    }

    router.push(callbackUrl ?? '/');
    router.refresh();
  };

  return (
    <>
      <form onSubmit={submit} className="mt-8 space-y-4">
        {expired && !error && (
          <div className="flex items-start gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="text-muted-foreground">
              Your session has ended. Sign in again.
            </span>
          </div>
        )}
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            autoComplete="email"
            required
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link href="/login/forgot" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
              Forgot password?
            </Link>
          </div>
          <PasswordInput
            id="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            required
          />
        </div>

        <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 cursor-pointer rounded accent-primary"
          />
          Stay signed in
        </label>

        <Button type="submit" className="w-full" loading={loading}>
          Sign in
        </Button>
      </form>

      {process.env.NODE_ENV !== 'production' && (
        <div className="mt-8 rounded-lg border bg-muted/40 p-3">
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            Seeded demo accounts — password <code className="rounded bg-background px-1 py-0.5">password123</code>
          </p>
          <div className="grid grid-cols-2 gap-1">
            {DEMO_ACCOUNTS.map((a) => (
              <button
                key={a.email}
                type="button"
                onClick={() => {
                  setEmail(a.email);
                  setPassword('password123');
                }}
                className="rounded px-2 py-1 text-left text-xs transition-colors hover:bg-accent"
              >
                <span className="block font-medium">{a.label}</span>
                <span className="block truncate text-muted-foreground">{a.email}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
