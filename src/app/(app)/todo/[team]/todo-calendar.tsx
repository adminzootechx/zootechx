'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { SearchBox } from '@/components/ui/search-box';
import { cn } from '@/lib/utils';
import { TodoDialog } from './todo-dialog';
import type { Person, TodoItem } from './types';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EVERYONE = '__all__';
/** Chips a day shows before collapsing the rest into "+N more". */
const VISIBLE = 3;

const longDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  });

export function TodoCalendar({
  team, month, monthTitle, days, today, items, people, meId, prevMonth, nextMonth, thisMonth,
}: {
  team: string;
  month: string;
  monthTitle: string;
  days: string[];
  today: string;
  items: TodoItem[];
  people: Person[];
  meId: string;
  prevMonth: string;
  nextMonth: string;
  thisMonth: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const canManage = people.length > 0;

  const [addingOn, setAddingOn] = useState<string | null>(null);
  const [openItem, setOpenItem] = useState<TodoItem | null>(null);
  const [dayList, setDayList] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const map = new Map<string, TodoItem[]>();
    for (const t of items) {
      if (!t.day) continue;
      map.set(t.day, [...(map.get(t.day) ?? []), t]);
    }
    // Open work first within a day, so what still needs doing is what shows.
    for (const list of map.values()) list.sort((a, b) => Number(a.done) - Number(b.done));
    return map;
  }, [items]);

  // Month links keep the search and person filter, so paging through months
  // does not quietly widen what you were looking at.
  const hrefFor = (target: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('month', target);
    return `${pathname}?${params.toString()}`;
  };

  const person = searchParams.get('person') ?? EVERYONE;
  const setPerson = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === EVERYONE) params.delete('person');
    else params.set('person', value);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const inMonth = (day: string) => day.startsWith(month);
  const agenda = days.filter((d) => inMonth(d) && byDay.has(d));

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" asChild>
            <Link href={hrefFor(prevMonth)} aria-label="Previous month" scroll={false}>
              <ChevronLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h2 className="display min-w-[11rem] px-2 text-center text-xl">{monthTitle}</h2>
          <Button variant="outline" size="icon" asChild>
            <Link href={hrefFor(nextMonth)} aria-label="Next month" scroll={false}>
              <ChevronRight className="h-4 w-4" />
            </Link>
          </Button>
          {month !== thisMonth && (
            <Button variant="ghost" size="sm" asChild className="ml-1">
              <Link href={hrefFor(thisMonth)} scroll={false}>Today</Link>
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:ml-auto">
          <SearchBox placeholder="Search the calendar…" />
          {canManage && (
            <Select value={person} onValueChange={setPerson}>
              <SelectTrigger className="sm:w-44" aria-label="Show whose work">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={EVERYONE}>Everyone</SelectItem>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.id === meId ? 'Mine' : p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button onClick={() => setAddingOn(today)}>
            <Plus />
            Add work
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border bg-border">
        <div className="grid grid-cols-7 gap-px">
          {WEEKDAYS.map((w) => (
            <div key={w} className="bg-muted/40 px-2 py-1.5 text-center text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              <span className="sm:hidden">{w[0]}</span>
              <span className="hidden sm:inline">{w}</span>
            </div>
          ))}

          {days.map((day) => {
            const list = byDay.get(day) ?? [];
            const isToday = day === today;
            const outside = !inMonth(day);
            const extra = list.length - VISIBLE;

            return (
              <div
                key={day}
                role="button"
                tabIndex={0}
                aria-label={`${longDay(day)}${list.length ? `, ${list.length} item${list.length === 1 ? '' : 's'}` : ''}. Add work`}
                onClick={() => setAddingOn(day)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAddingOn(day); }
                }}
                className={cn(
                  'group relative flex min-h-[4.5rem] cursor-pointer flex-col bg-card p-1.5 text-left transition-colors sm:min-h-[6.5rem] lg:min-h-[7.5rem]',
                  'hover:bg-accent/40 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  outside && 'bg-muted/20'
                )}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      'flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs tabular-nums',
                      isToday && 'bg-highlight font-semibold text-highlight-foreground',
                      !isToday && outside && 'text-muted-foreground/50'
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                  <Plus
                    aria-hidden
                    className="h-3.5 w-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                  />
                </div>

                {/* Titles need room; a phone gets dots and the agenda below instead. */}
                <div className="mt-1 hidden min-w-0 space-y-1 sm:block">
                  {list.slice(0, VISIBLE).map((t) => (
                    <Chip
                      key={t.id} item={t} today={today} showOwner={canManage && t.assignee?.id !== meId}
                      onOpen={() => setOpenItem(t)}
                    />
                  ))}
                  {extra > 0 && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setDayList(day); }}
                      className="w-full rounded px-1 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      +{extra} more
                    </button>
                  )}
                </div>

                {list.length > 0 && (
                  <div className="mt-auto flex gap-0.5 pt-1 sm:hidden" aria-hidden>
                    {list.slice(0, 4).map((t) => (
                      <span
                        key={t.id}
                        className={cn('h-1.5 w-1.5 rounded-full', t.done ? 'bg-muted-foreground/40' : 'bg-primary')}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* The grid on a phone is dots; this is where the work itself is readable. */}
      <div className="mt-5 space-y-4 sm:hidden">
        {agenda.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">
            Nothing planned this month. Tap a day to add work.
          </p>
        ) : agenda.map((day) => (
          <section key={day}>
            <h3 className={cn('mb-1.5 text-xs font-semibold', day === today && 'text-primary')}>
              {longDay(day)}
            </h3>
            <div className="space-y-1">
              {byDay.get(day)!.map((t) => (
                <Chip
                  key={t.id} item={t} today={today} showOwner={canManage && t.assignee?.id !== meId}
                  onOpen={() => setOpenItem(t)} roomy
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      {addingOn && (
        <TodoDialog
          key={`add-${addingOn}`}
          team={team} defaultDay={addingOn} people={people} meId={meId} requireDay
          open onOpenChange={(v) => { if (!v) setAddingOn(null); }}
        />
      )}
      {openItem && (
        <TodoDialog
          key={openItem.id}
          team={team} item={openItem} people={people} meId={meId} requireDay
          open onOpenChange={(v) => { if (!v) setOpenItem(null); }}
        />
      )}

      <Dialog open={dayList !== null} onOpenChange={(v) => { if (!v) setDayList(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dayList ? longDay(dayList) : ''}</DialogTitle>
            <DialogDescription>Everything planned for this day.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            {(dayList ? byDay.get(dayList) ?? [] : []).map((t) => (
              <Chip
                key={t.id} item={t} today={today} showOwner={canManage && t.assignee?.id !== meId} roomy
                onOpen={() => { setDayList(null); setOpenItem(t); }}
              />
            ))}
          </div>
          <Button
            variant="outline" className="mt-2"
            onClick={() => { const d = dayList; setDayList(null); setAddingOn(d); }}
          >
            <Plus />
            Add to this day
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Chip({
  item, today, showOwner, onOpen, roomy = false,
}: {
  item: TodoItem;
  today: string;
  showOwner: boolean;
  onOpen: () => void;
  roomy?: boolean;
}) {
  const overdue = !item.done && item.day !== null && item.day < today;

  return (
    <button
      type="button"
      // Opening an item must not also start adding one to its day.
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      title={item.title}
      className={cn(
        'block w-full truncate rounded-md border-l-2 text-left transition-colors',
        roomy ? 'px-2.5 py-2 text-sm' : 'px-1.5 py-0.5 text-[11px] leading-snug',
        item.done
          ? 'border-muted-foreground/30 bg-muted/60 text-muted-foreground line-through'
          : overdue
            ? 'border-destructive bg-destructive/10 text-foreground hover:bg-destructive/15'
            : 'border-primary bg-primary/10 text-foreground hover:bg-primary/15'
      )}
    >
      {showOwner && item.assignee && (
        <span className="font-semibold">{item.assignee.name.split(' ')[0]}: </span>
      )}
      {item.title}
    </button>
  );
}
