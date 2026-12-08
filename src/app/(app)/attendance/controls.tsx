'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, CheckCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { markAttendanceAction, markRestPresentAction } from '@/server/actions/attendance';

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

/** Present / Absent for one person on one day. Clicking the current mark clears it. */
export function MarkButtons({
  userId, name, day, current,
}: {
  userId: string;
  name: string;
  day: string;
  current: 'PRESENT' | 'ABSENT' | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const mark = (status: 'PRESENT' | 'ABSENT') => {
    startTransition(async () => {
      const res = await markAttendanceAction({ userId, day, status: current === status ? 'CLEAR' : status });
      if (!res.ok) {
        toast({ title: 'Could not save', description: res.error, variant: 'error' });
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex justify-end gap-2">
      <Button
        size="sm"
        variant={current === 'PRESENT' ? 'success' : 'outline'}
        disabled={pending}
        aria-pressed={current === 'PRESENT'}
        aria-label={`Mark ${name} present`}
        onClick={() => mark('PRESENT')}
      >
        <Check />
        Present
      </Button>
      <Button
        size="sm"
        variant={current === 'ABSENT' ? 'destructive' : 'outline'}
        disabled={pending}
        aria-pressed={current === 'ABSENT'}
        aria-label={`Mark ${name} absent`}
        onClick={() => mark('ABSENT')}
      >
        <X />
        Absent
      </Button>
    </div>
  );
}

/** Marks everyone not yet marked (and not on leave) as present. */
export function MarkRestButton({ day, remaining }: { day: string; remaining: number }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={remaining === 0}
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await markRestPresentAction(day);
          if (!res.ok) {
            toast({ title: 'Could not save', description: res.error, variant: 'error' });
            return;
          }
          toast({ title: `Marked ${res.data?.count ?? 0} present`, variant: 'success' });
          router.refresh();
        })
      }
    >
      <CheckCheck />
      Mark the rest present
    </Button>
  );
}
