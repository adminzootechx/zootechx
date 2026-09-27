'use client';

import { useOptimistic, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Check, ListTodo, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { SearchBox } from '@/components/ui/search-box';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { setTodoDoneAction } from '@/server/actions/todo';
import { TodoDialog } from './todo-dialog';
import type { Person, TodoItem } from './types';

const EVERYONE = '__all__';

export function TodoList({
  team, label, items, people, meId, today,
}: {
  team: string;
  label: string;
  items: TodoItem[];
  people: Person[];
  meId: string;
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [, startTransition] = useTransition();

  const canManage = people.length > 0;
  const [adding, setAdding] = useState(false);
  const [openItem, setOpenItem] = useState<TodoItem | null>(null);

  // The tick lands the moment it is clicked; waiting on the round trip makes a
  // checkbox feel broken.
  const [shown, toggleShown] = useOptimistic(
    items,
    (current: TodoItem[], id: string) =>
      current.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
  );

  const toggle = (item: TodoItem) => {
    startTransition(async () => {
      toggleShown(item.id);
      const res = await setTodoDoneAction(item.id, !item.done);
      if (!res.ok) toast({ title: 'Could not update it', description: res.error, variant: 'error' });
      router.refresh();
    });
  };

  const person = searchParams.get('person') ?? EVERYONE;
  const setPerson = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === EVERYONE) params.delete('person');
    else params.set('person', value);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const open = shown.filter((t) => !t.done);
  const done = shown.filter((t) => t.done);
  const filtered = Boolean(searchParams.get('q') || searchParams.get('person'));

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <SearchBox placeholder={`Search ${label.toLowerCase()} to-dos…`} />
        {canManage && (
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger className="sm:w-48" aria-label="Show whose to-dos">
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
        <Button className="sm:ml-auto" onClick={() => setAdding(true)}>
          <Plus />
          Add a to-do
        </Button>
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={ListTodo}
          title={filtered ? 'Nothing matches' : 'Nothing on the list yet'}
          description={
            filtered
              ? 'Try another search, or clear the filter.'
              : canManage
                ? `Add a to-do to your own list, or put one on someone else's.`
                : 'Add what you are working on, so you and the admins can see where it stands.'
          }
          action={!filtered ? (
            <Button onClick={() => setAdding(true)}><Plus />Add a to-do</Button>
          ) : undefined}
        />
      ) : (
        <div className="space-y-6">
          <Section title="To do" count={open.length}>
            {open.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted-foreground">All done.</p>
            ) : open.map((t) => (
              <Row
                key={t.id} item={t} today={today} showOwner={canManage}
                onToggle={() => toggle(t)} onOpen={() => setOpenItem(t)}
              />
            ))}
          </Section>

          {done.length > 0 && (
            <Section title="Done" count={done.length}>
              {done.map((t) => (
                <Row
                  key={t.id} item={t} today={today} showOwner={canManage}
                  onToggle={() => toggle(t)} onOpen={() => setOpenItem(t)}
                />
              ))}
            </Section>
          )}
        </div>
      )}

      <TodoDialog
        team={team} people={people} meId={meId} requireDay={false}
        open={adding} onOpenChange={setAdding}
      />
      {openItem && (
        <TodoDialog
          key={openItem.id}
          team={team} item={openItem} people={people} meId={meId} requireDay={false}
          open onOpenChange={(v) => { if (!v) setOpenItem(null); }}
        />
      )}
    </>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        {title}
        <span className="text-xs font-normal text-muted-foreground">{count}</span>
      </h2>
      <div className="divide-y rounded-xl border bg-card">{children}</div>
    </section>
  );
}

function Row({
  item, today, showOwner, onToggle, onOpen,
}: {
  item: TodoItem;
  today: string;
  showOwner: boolean;
  onToggle: () => void;
  onOpen: () => void;
}) {
  const overdue = !item.done && item.day !== null && item.day < today;
  const dueToday = !item.done && item.day === today;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); }
      }}
      className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={item.done}
        aria-label={item.done ? `Mark "${item.title}" not done` : `Mark "${item.title}" done`}
        // Ticking it off must not also open it.
        onClick={(e) => { e.stopPropagation(); onToggle(); }}
        onKeyDown={(e) => e.stopPropagation()}
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
          item.done
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-muted-foreground/40 hover:border-primary'
        )}
      >
        {item.done && <Check className="h-3 w-3" strokeWidth={3} />}
      </button>

      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm', item.done && 'text-muted-foreground line-through')}>
          {item.title}
        </p>
        {(item.addedBy || (showOwner && item.assignee)) && (
          <p className="truncate text-xs text-muted-foreground">
            {showOwner && item.assignee ? item.assignee.name : null}
            {showOwner && item.assignee && item.addedBy ? ' · ' : null}
            {item.addedBy ? `added by ${item.addedBy}` : null}
          </p>
        )}
      </div>

      {item.day && (
        <span
          className={cn(
            'shrink-0 rounded-md px-1.5 py-0.5 text-xs tabular-nums',
            overdue ? 'bg-destructive/10 text-destructive'
              : dueToday ? 'bg-warning/15 text-warning-foreground dark:text-warning'
                : 'text-muted-foreground'
          )}
        >
          {overdue ? 'Overdue · ' : dueToday ? 'Today · ' : ''}
          {new Date(`${item.day}T12:00:00Z`).toLocaleDateString('en-IN', {
            day: 'numeric', month: 'short', timeZone: 'UTC',
          })}
        </span>
      )}
    </div>
  );
}
