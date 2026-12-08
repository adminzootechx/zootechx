'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { APPLY_LEAVE_TYPES, LEAVE_TYPES, dayCount, isDay } from '@/lib/attendance';
import {
  applyLeaveAction, cancelLeaveAction, decideLeaveAction,
} from '@/server/actions/attendance';

/** Run an action, say how it went, and reload the page's figures. */
function useRun() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const run = (
    action: () => Promise<{ ok: boolean; error?: string }>,
    done: string,
    after?: () => void
  ) => {
    startTransition(async () => {
      const res = await action();
      if (!res.ok) {
        toast({ title: 'That did not work', description: res.error, variant: 'error' });
      } else {
        toast({ title: done, variant: 'success' });
        after?.();
      }
      router.refresh();
    });
  };

  return { pending, run };
}

export function ApplyLeave({ today }: { today: string }) {
  const { pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const blank = { type: 'CASUAL', from: today, to: today, reason: '' };
  const [form, setForm] = useState(blank);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const days = isDay(form.from) && isDay(form.to) && form.to >= form.from
    ? dayCount(form.from, form.to)
    : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(() => applyLeaveAction(form), 'Leave request sent', () => {
      setOpen(false);
      setForm(blank);
    });
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        Apply for leave
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apply for leave</DialogTitle>
            <DialogDescription>An admin approves or rejects it. You can follow it here.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={form.type} onValueChange={(v) => set({ type: v, ...(v === 'HALF_DAY' ? { to: form.from } : {}) })}>
                <SelectTrigger aria-label="Type of leave"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {APPLY_LEAVE_TYPES.map((key) => (
                    <SelectItem key={key} value={key}>{LEAVE_TYPES[key]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className={form.type === 'HALF_DAY' ? 'space-y-3' : 'grid gap-3 sm:grid-cols-2'}>
              <div className="space-y-1.5">
                <Label htmlFor="l-from">{form.type === 'HALF_DAY' ? 'Day' : 'First day'}</Label>
                <Input
                  id="l-from" type="date" required value={form.from}
                  onChange={(e) =>
                    set({ from: e.target.value, to: form.type === 'HALF_DAY' || form.to < e.target.value ? e.target.value : form.to })
                  }
                />
              </div>
              {form.type !== 'HALF_DAY' && <div className="space-y-1.5">
                <Label htmlFor="l-to">Last day</Label>
                <Input
                  id="l-to" type="date" required min={form.from} value={form.to}
                  onChange={(e) => set({ to: e.target.value })}
                />
              </div>}
            </div>
            {days !== null && form.type !== 'HALF_DAY' && (
              <p className="text-xs text-muted-foreground">
                {days} calendar day{days === 1 ? '' : 's'}
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="l-reason">Reason</Label>
              <Textarea
                id="l-reason" required maxLength={500} rows={3} value={form.reason}
                onChange={(e) => set({ reason: e.target.value })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" loading={pending}>Send request</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CancelLeave({ id }: { id: string }) {
  const { pending, run } = useRun();
  return (
    <Button
      variant="ghost" size="sm" loading={pending}
      onClick={() => run(() => cancelLeaveAction(id), 'Request withdrawn')}
    >
      Withdraw
    </Button>
  );
}

export function DecideLeave({ id, name }: { id: string; name: string }) {
  const { pending, run } = useRun();
  const [note, setNote] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        value={note} maxLength={300} placeholder="Note (optional)"
        aria-label={`Note for ${name}`} className="w-full sm:w-48"
        onChange={(e) => setNote(e.target.value)}
      />
      <Button
        size="sm" loading={pending}
        onClick={() => run(() => decideLeaveAction(id, 'APPROVED', note), 'Leave approved')}
      >
        <Check />
        Approve
      </Button>
      <Button
        size="sm" variant="outline" disabled={pending}
        onClick={() => run(() => decideLeaveAction(id, 'REJECTED', note), 'Leave rejected')}
      >
        <X />
        Reject
      </Button>
    </div>
  );
}
