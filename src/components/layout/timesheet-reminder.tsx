'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Working hours: a reminder at 10:00 asks about 09:00–10:00, …, at 19:00 about 18:00–19:00. */
const FIRST_HOUR = 9;
const LAST_HOUR = 18;
/** An unanswered popup counts as ignored after this long. */
const IGNORE_AFTER_MS = 2 * 60_000;

interface Slot { date: string; hour: number; label: string }

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The hour that has just finished, if it falls in working time. */
function lastHour(now = new Date()): { date: string; hour: number } | null {
  const hour = now.getHours() - 1;
  if (now.getDay() === 0 || hour < FIRST_HOUR || hour > LAST_HOUR) return null;
  return { date: localDate(now), hour };
}

const seenKey = (s: { date: string; hour: number }) => `timesheet-reminder:${s.date}:${s.hour}`;

/**
 * Pops up under the bell each hour when the hour just gone is missing from the
 * timesheet. "Later", closing it, or leaving it alone moves it into the
 * notifications list instead.
 */
export function TimesheetReminder() {
  const router = useRouter();
  const [slot, setSlot] = useState<Slot | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const check = useCallback(async () => {
    const s = lastHour();
    if (!s || localStorage.getItem(seenKey(s))) return;
    try {
      const res = await fetch(`/api/timesheet/reminder?date=${s.date}&hour=${s.hour}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { due: boolean; label?: string };
      localStorage.setItem(seenKey(s), '1');
      if (data.due) setSlot({ ...s, label: data.label ?? '' });
    } catch {
      /* offline — the next hour will ask again */
    }
  }, []);

  // Check now, then just after every hour boundary.
  useEffect(() => {
    void check();
    let t: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const now = new Date();
      const next = new Date(now);
      next.setHours(now.getHours() + 1, 0, 5, 0);
      t = setTimeout(() => { void check(); schedule(); }, next.getTime() - now.getTime());
    };
    schedule();
    return () => clearTimeout(t);
  }, [check]);

  const ignore = useCallback((s: Slot) => {
    setSlot(null);
    void fetch(`/api/timesheet/reminder?date=${s.date}&hour=${s.hour}`, { method: 'POST' })
      .then(() => window.dispatchEvent(new Event('notifications:refresh')))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!slot) return;
    timer.current = setTimeout(() => ignore(slot), IGNORE_AFTER_MS);
    return () => clearTimeout(timer.current);
  }, [slot, ignore]);

  if (!slot) return null;

  return (
    <div
      role="alert"
      className="fixed right-4 top-16 z-50 w-[22rem] max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg animate-in fade-in slide-in-from-top-2"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Clock className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Log your time</p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            What did you work on from {slot.label}?
          </p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => { clearTimeout(timer.current); setSlot(null); router.push('/timesheet'); }}>
              Log now
            </Button>
            <Button size="sm" variant="outline" onClick={() => ignore(slot)}>Later</Button>
          </div>
        </div>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => ignore(slot)}
          className="rounded p-1 text-muted-foreground hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
