'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { requestPasswordResetAction } from '@/server/actions/account';

export function ForgotForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (sent) {
    return (
      <div className="mt-8 space-y-4">
        <div className="flex gap-3 rounded-lg border p-3 text-sm">
          <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>If {email} has an account, a reset link is on its way. It works for one hour.</p>
        </div>
        <Link href="/login" className="block text-center text-sm text-muted-foreground hover:text-foreground hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form
      className="mt-8 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const res = await requestPasswordResetAction(email);
          if (!res.ok) { setError(res.error ?? 'Something went wrong.'); return; }
          setSent(true);
        });
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email" type="email" value={email} required autoComplete="email"
          onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com"
        />
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
      <Button type="submit" className="w-full" loading={pending}>Send reset link</Button>
      <Link href="/login" className="block text-center text-sm text-muted-foreground hover:text-foreground hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}
