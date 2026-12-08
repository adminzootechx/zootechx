'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, UserPlus } from 'lucide-react';
import type { Role } from '@prisma/client';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { createTeamMemberAction } from '@/server/actions/team';

/** What each role actually gets, in the reader's terms rather than the matrix's. */
export const ROLE_COPY: Record<Role, string> = {
  SUPER_ADMIN: 'Everything, including the vault, settings and the admin panel',
  SUB_ADMIN: 'Retired role — choose another',
  SALES: 'Their own leads and clients, follow-ups and proposals',
  DEVELOPER: 'Projects they are on, milestones and daily logs. No money',
  MARKETING: 'The marketing calendar and leads. No money',
  ACCOUNTS: 'Invoices and payments only',
  CLIENT: 'Retired role — choose another',
};

export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: 'Super admin',
  SUB_ADMIN: 'Sub admin (retired)',
  SALES: 'Sales',
  DEVELOPER: 'Developer',
  MARKETING: 'Marketing',
  ACCOUNTS: 'Accounts',
  CLIENT: 'Client (retired)',
};

export function NewMemberDialog({
  assignable,
}: {
  /** Roles this signed-in person is allowed to hand out. */
  assignable: Role[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  /** Shown once after creating, in case the email does not arrive. */
  const [created, setCreated] = useState<{ name: string; email: string; password: string; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const blank = useMemo(
    () => ({
      name: '',
      email: '',
      phone: '',
      role: (assignable.includes('SALES') ? 'SALES' : assignable[0]) as Role,
    }),
    [assignable]
  );
  const [form, setForm] = useState(blank);

  const set = (key: keyof typeof form) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: [] } : e));
  };

  const err = (key: string) => errors[key]?.[0];

  const submit = () => {
    setErrors({});
    startTransition(async () => {
      const res = await createTeamMemberAction({
        name: form.name,
        email: form.email,
        phone: form.phone || undefined,
        role: form.role,
        status: 'ACTIVE',
      });

      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        const first = Object.values(res.fieldErrors ?? {}).flat()[0];
        toast({
          title: 'Could not create the account',
          description: first ?? res.error,
          variant: 'error',
        });
        return;
      }

      setCreated({
        name: res.data!.name, email: res.data!.email,
        password: res.data!.password, emailed: res.data!.emailed,
      });
      setCopied(false);
      setForm(blank);
      router.refresh();
    });
  };

  return (
    <>
      <Button onClick={() => { setForm(blank); setCreated(null); setOpen(true); }}>
        <UserPlus />
        Add member
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
{created ? (
          <>
          <DialogHeader>
            <DialogTitle>{created?.name} can now sign in</DialogTitle>
            <DialogDescription>
              {created?.emailed
                ? `Their password has been emailed to ${created?.email}.`
                : `The email to ${created?.email} could not be sent. Pass this password on yourself.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Starting password</Label>
            <div className="flex gap-1.5">
              <Input readOnly value={created?.password ?? ''} className="font-mono" />
              <Button
                type="button" variant="outline" size="icon" aria-label="Copy password"
                onClick={async () => {
                  await navigator.clipboard.writeText(created?.password ?? '');
                  setCopied(true);
                }}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Shown only now. You can set a new one later from Edit.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => { setOpen(false); setCreated(null); }}>Done</Button>
          </DialogFooter>
          </>
          ) : (
          <>
          <DialogHeader>
            <DialogTitle>Add a team member</DialogTitle>
            <DialogDescription>
              One account per person. A shared login leaves an audit trail that
              cannot say who did anything.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="m-name">Full name</Label>
                <Input
                  id="m-name" value={form.name}
                  onChange={(e) => set('name')(e.target.value)}
                  aria-invalid={Boolean(err('name'))}
                />
                {err('name') && <p className="text-xs text-destructive">{err('name')}</p>}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="m-email">Email</Label>
                <Input
                  id="m-email" type="email" value={form.email}
                  onChange={(e) => set('email')(e.target.value)}
                  aria-invalid={Boolean(err('email'))}
                  placeholder="name@zootechx.com"
                />
                {err('email') && <p className="text-xs text-destructive">{err('email')}</p>}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={form.role} onValueChange={(v) => set('role')(v)}>
                <SelectTrigger aria-invalid={Boolean(err('role'))}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {assignable.map((r) => (
                    <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{ROLE_COPY[form.role]}</p>
              {err('role') && <p className="text-xs text-destructive">{err('role')}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="m-phone">Phone</Label>
              <Input
                id="m-phone" value={form.phone}
                onChange={(e) => set('phone')(e.target.value)}
                placeholder="Optional"
              />
            </div>

            <p className="rounded-lg border bg-muted/40 p-2.5 text-xs text-muted-foreground">
              A starting password is made for them and emailed to this address.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              onClick={submit}
              loading={pending}
              disabled={!form.name || !form.email}
            >
              Create account
            </Button>
          </DialogFooter>
          </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
