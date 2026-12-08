'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { resetPasswordAction } from '@/server/actions/account';

export function ResetForm({ token }: { token: string }) {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!token) {
    return (
      <div className="mt-8 space-y-4 text-sm">
        <p>This link is incomplete. Ask for a new one.</p>
        <Link href="/login/forgot" className="text-muted-foreground hover:text-foreground hover:underline">Forgot password</Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="mt-8 space-y-4">
        <div className="flex gap-3 rounded-lg border p-3 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>Your password has been changed. Sign in with the new one.</p>
        </div>
        <Button asChild className="w-full"><Link href="/login">Sign in</Link></Button>
      </div>
    );
  }

  return (
    <form
      className="mt-8 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null); setErrors({});
        startTransition(async () => {
          const res = await resetPasswordAction({ token, newPassword, confirmPassword });
          if (!res.ok) { setError(res.error ?? 'Something went wrong.'); setErrors(res.fieldErrors ?? {}); return; }
          setDone(true);
        });
      }}
    >
      {error && <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive">{error}</p>}
      <div className="space-y-1.5">
        <Label htmlFor="new-password">New password</Label>
        <PasswordInput id="new-password" value={newPassword} autoComplete="new-password" required
          onChange={(e) => setNewPassword(e.target.value)} />
        {errors.newPassword?.[0] && <p className="text-xs text-destructive">{errors.newPassword[0]}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="confirm-password">Type it again</Label>
        <PasswordInput id="confirm-password" value={confirmPassword} autoComplete="new-password" required
          onChange={(e) => setConfirmPassword(e.target.value)} />
        {errors.confirmPassword?.[0] && <p className="text-xs text-destructive">{errors.confirmPassword[0]}</p>}
      </div>
      <Button type="submit" className="w-full" loading={pending}>Save new password</Button>
    </form>
  );
}
