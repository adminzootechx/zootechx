'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LogIn, LogOut, Pencil, Plus } from 'lucide-react';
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
import {
  checkInAction, checkOutAction, correctAttendanceAction,
} from '@/server/actions/attendance';

export function CheckButtons({ state }: { state: 'out' | 'in' | 'done' }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const run = (action: typeof checkInAction, done: string) => {
    startTransition(async () => {
      const res = await action();
      toast(res.ok
        ? { title: done, variant: 'success' }
        : { title: 'Could not record it', description: res.error, variant: 'error' });
      router.refresh();
    });
  };

  if (state === 'done') {
    return <p className="text-sm font-medium text-success">Done for today</p>;
  }
  return state === 'out' ? (
    <Button onClick={() => run(checkInAction, 'Checked in')} loading={pending}>
      <LogIn />
      Check in
    </Button>
  ) : (
    <Button variant="outline" onClick={() => run(checkOutAction, 'Checked out')} loading={pending}>
      <LogOut />
      Check out
    </Button>
  );
}

const EVERYONE = '__all__';

export function PersonFilter({
  people, month, person,
}: {
  people: Array<{ id: string; name: string }>;
  month: string;
  person?: string;
}) {
  const router = useRouter();
  return (
    <Select
      value={person ?? EVERYONE}
      onValueChange={(v) =>
        router.replace(`/attendance?month=${month}${v === EVERYONE ? '' : `&person=${v}`}`, { scroll: false })
      }
    >
      <SelectTrigger className="sm:w-52" aria-label="Show whose attendance">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={EVERYONE}>Everyone</SelectItem>
        {people.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function CorrectDialog({
  people, today, record,
}: {
  people: Array<{ id: string; name: string }>;
  today: string;
  /** Absent when adding a day that was never recorded. */
  record?: { userId: string; name: string; day: string; checkIn: string; checkOut: string };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

  const blank = {
    userId: record?.userId ?? '',
    day: record?.day ?? today,
    checkIn: record?.checkIn ?? '',
    checkOut: record?.checkOut ?? '',
    note: '',
  };
  const [form, setForm] = useState(blank);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await correctAttendanceAction({ ...form, checkOut: form.checkOut || undefined });
      if (!res.ok) {
        toast({ title: 'Could not save', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: 'Attendance saved', variant: 'success' });
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <>
      {record ? (
        <Button
          variant="ghost" size="icon"
          aria-label={`Correct ${record.name} on ${record.day}`}
          onClick={() => { setForm(blank); setOpen(true); }}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      ) : (
        <Button variant="outline" onClick={() => { setForm(blank); setOpen(true); }}>
          <Plus />
          Add entry
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{record ? 'Correct attendance' : 'Add attendance'}</DialogTitle>
            <DialogDescription>
              Your name and reason are kept with the entry, and it is written to the activity log.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Employee</Label>
              {record ? (
                <p className="text-sm font-medium">{record.name}</p>
              ) : (
                <Select value={form.userId} onValueChange={(v) => set({ userId: v })}>
                  <SelectTrigger aria-label="Employee"><SelectValue placeholder="Choose a person" /></SelectTrigger>
                  <SelectContent>
                    {people.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="c-day">Date</Label>
                <Input id="c-day" type="date" max={today} required disabled={Boolean(record)}
                  value={form.day} onChange={(e) => set({ day: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="c-in">Check in</Label>
                <Input id="c-in" type="time" required
                  value={form.checkIn} onChange={(e) => set({ checkIn: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="c-out">Check out</Label>
                <Input id="c-out" type="time"
                  value={form.checkOut} onChange={(e) => set({ checkOut: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="c-note">Reason</Label>
              <Input id="c-note" required maxLength={300} placeholder="e.g. Forgot to check out"
                value={form.note} onChange={(e) => set({ note: e.target.value })} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" loading={pending} disabled={!form.userId}>Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
