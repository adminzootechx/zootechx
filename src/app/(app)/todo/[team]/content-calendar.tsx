'use client';

import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarCheck, Check, ChevronLeft, ChevronRight, Lightbulb, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { SearchBox } from '@/components/ui/search-box';
import { useToast } from '@/components/ui/toast';
import {
  CHANNELS, CHANNEL_KEYS, STAGES, STAGE_KEYS, timeLabel, type Channel, type Stage,
} from '@/lib/content';
import { cn, initials } from '@/lib/utils';
import { moveTodoAction } from '@/server/actions/todo';
import { ChannelIcon } from './channel-icon';
import { PostDialog, type PostDraft } from './post-dialog';
import type { Person, PostItem } from './types';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ALL = '__all__';
/** Posts a day shows in month view before collapsing the rest into "+N more". */
const VISIBLE = 3;

const format = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' });
const longDay = (day: string) => format(day, { weekday: 'long', day: 'numeric', month: 'long' });

type Target = { month?: string; week?: string };
type Dragged = { kind: 'new'; channel: Channel } | { kind: 'move'; id: string };

/**
 * The Marketing calendar, on two tabs that work alike: the to-do calendar holds
 * the work, the ideation calendar holds thoughts that are not work yet.
 *
 * A platform tile dropped on a day plans a post there; a post dropped on
 * another day moves. Touch screens have no drag, so a tile can also be tapped
 * and then a day, which is the same path the keyboard takes.
 */
export function ContentCalendar({
  ideas, view, month, nav, days, today, items, people, meId,
}: {
  ideas: boolean;
  view: 'month' | 'week';
  month: string;
  nav: { title: string; prev: Target; next: Target; current: Target; isCurrent: boolean; otherView: Target };
  days: string[];
  today: string;
  items: PostItem[];
  people: Person[];
  meId: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const [, startTransition] = useTransition();
  const canManage = people.length > 0;
  const noun = ideas ? 'idea' : 'post';

  const [draft, setDraft] = useState<PostDraft | null>(null);
  const [openItem, setOpenItem] = useState<PostItem | null>(null);
  const [dayList, setDayList] = useState<string | null>(null);

  const [channel, setChannel] = useState<string>(ALL);
  const [stage, setStage] = useState<Stage | null>(null);

  // The post lands on its new day on drop, not after the round trip.
  const [shown, moveShown] = useOptimistic(
    items,
    (current: PostItem[], move: { id: string; day: string }) =>
      current.map((t) => (t.id === move.id ? { ...t, day: move.day } : t))
  );

  const dragged = useRef<Dragged | null>(null);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  /** A tile that was tapped and is waiting for a day. */
  const [picked, setPicked] = useState<Channel | null>(null);

  useEffect(() => {
    if (!picked) return;
    const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked(null); };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [picked]);

  const inMonth = (day: string) => view === 'week' || day.startsWith(month);
  const onChannel = useMemo(
    () => shown.filter((t) => channel === ALL || t.channels.includes(channel as Channel)),
    [shown, channel]
  );
  const byDay = useMemo(() => {
    const map = new Map<string, PostItem[]>();
    for (const t of onChannel) {
      if (!t.day || (!ideas && stage && t.stage !== stage)) continue;
      map.set(t.day, [...(map.get(t.day) ?? []), t]);
    }
    // What still needs doing first, then by the clock; untimed posts last.
    for (const list of map.values()) {
      list.sort((a, b) => Number(a.done) - Number(b.done) || (a.time || '99').localeCompare(b.time || '99'));
    }
    return map;
  }, [onChannel, stage, ideas]);

  const count = (s: Stage) => onChannel.filter((t) => t.stage === s && t.day && inMonth(t.day)).length;

  // Links keep the search and person filter, so paging does not quietly widen
  // what you were looking at.
  const hrefFor = (target: Target, to: 'month' | 'week' = view) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const key of ['month', 'week', 'view']) params.delete(key);
    if (to === 'week') params.set('view', 'week');
    for (const [key, value] of Object.entries(target)) if (value) params.set(key, value);
    return `${pathname}?${params.toString()}`;
  };

  const tabHref = (tab: 'todo' | 'ideas') => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === 'ideas') params.set('tab', 'ideas');
    else params.delete('tab');
    const qs = params.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  const person = searchParams.get('person') ?? ALL;
  const setPerson = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value === ALL) params.delete('person');
    else params.set('person', value);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  /** A new post belongs to whoever's calendar is on screen. */
  const plan = (day: string, channels?: Channel[]) => {
    setPicked(null);
    setDraft({ day, channels, assigneeId: canManage && person !== ALL ? person : undefined });
  };

  /** A day opens its list; with a tile in hand it plans that platform there instead. */
  const openDay = (day: string) => (picked ? plan(day, [picked]) : setDayList(day));

  const move = (id: string, day: string) => {
    const post = shown.find((t) => t.id === id);
    if (!post || post.day === day || !post.canRewrite) return;
    startTransition(async () => {
      moveShown({ id, day });
      const res = await moveTodoAction(id, day);
      if (res.ok) {
        toast({ title: `Moved to ${format(day, { weekday: 'short', day: 'numeric', month: 'short' })}`, variant: 'success' });
      } else {
        toast({ title: 'Could not move it', description: res.error, variant: 'error' });
      }
      // Either way: on success to confirm, on failure to put it back.
      router.refresh();
    });
  };

  const startDrag = (e: React.DragEvent, what: Dragged) => {
    dragged.current = what;
    setPicked(null);
    setDragging(true);
    // Firefox will not start a drag that carries no data.
    e.dataTransfer.setData('text/plain', '');
    e.dataTransfer.effectAllowed = what.kind === 'new' ? 'copy' : 'move';
  };
  const endDrag = () => { dragged.current = null; setDragging(false); setOver(null); };

  /** Everything that makes an element a day you can drop on, tap or press. */
  const dayProps = (day: string) => {
    const n = byDay.get(day)?.length ?? 0;
    return {
      role: 'button',
      tabIndex: 0,
      'aria-label': `${longDay(day)}${n ? `, ${n} ${noun}${n === 1 ? '' : 's'}` : ''}. ${picked ? `Add ${CHANNELS[picked].label} ${noun}` : 'Open this day'}`,
      onClick: () => openDay(day),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDay(day); }
      },
      onDragOver: (e: React.DragEvent) => {
        // Only our own tiles and posts; a file dragged in from outside is not one.
        if (!dragged.current) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = dragged.current.kind === 'new' ? 'copy' : 'move';
        setOver(day);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((d) => (d === day ? null : d));
      },
      onDrop: (e: React.DragEvent) => {
        const what = dragged.current;
        if (!what) return;
        e.preventDefault();
        endDrag();
        if (what.kind === 'new') plan(day, [what.channel]);
        else move(what.id, day);
      },
    } as const;
  };
  const dayTone = (day: string) => cn(
    'cursor-pointer select-none text-left transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    over === day ? 'bg-highlight/50 ring-2 ring-inset ring-foreground/40'
      : (dragging || picked) ? 'hover:bg-highlight/40' : 'hover:bg-accent/40'
  );

  const card = (t: PostItem, size: 'small' | 'full') => (
    <PostCard
      key={t.id} item={t} idea={ideas} today={today} size={size}
      showOwner={canManage && person === ALL}
      onOpen={() => { setDayList(null); setOpenItem(t); }}
      onDragStart={(e) => startDrag(e, { kind: 'move', id: t.id })}
      onDragEnd={endDrag}
    />
  );

  const agenda = days.filter((d) => inMonth(d) && byDay.has(d));
  const anyFilter = channel !== ALL || (!ideas && stage !== null);

  return (
    <>
      <nav className="mb-4 flex gap-5 border-b" aria-label="Calendars">
        {([
          { tab: 'todo', label: 'To-do calendar', icon: CalendarCheck },
          { tab: 'ideas', label: 'Ideation calendar', icon: Lightbulb },
        ] as const).map(({ tab, label, icon: Icon }) => {
          const on = (tab === 'ideas') === ideas;
          return (
            <Link
              key={tab} href={tabHref(tab)} aria-current={on ? 'page' : undefined}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 pb-2.5 text-sm font-medium transition-colors',
                on ? 'border-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" asChild>
            <Link href={hrefFor(nav.prev)} aria-label={`Previous ${view}`} scroll={false}><ChevronLeft className="h-4 w-4" /></Link>
          </Button>
          <h2 className="display min-w-[10rem] px-1 text-center text-lg sm:text-xl">{nav.title}</h2>
          <Button variant="outline" size="icon" asChild>
            <Link href={hrefFor(nav.next)} aria-label={`Next ${view}`} scroll={false}><ChevronRight className="h-4 w-4" /></Link>
          </Button>
          {!nav.isCurrent && (
            <Button variant="ghost" size="sm" asChild>
              <Link href={hrefFor(nav.current)} scroll={false}>Today</Link>
            </Button>
          )}
        </div>

        <div className="flex rounded-lg border bg-card p-0.5" role="group" aria-label="Calendar view">
          {(['month', 'week'] as const).map((v) => (
            <Link
              key={v} scroll={false} aria-current={v === view ? 'page' : undefined}
              href={v === view ? hrefFor({ [v]: searchParams.get(v) ?? undefined }) : hrefFor(nav.otherView, v)}
              className={cn(
                'rounded-md px-3 py-1 text-sm font-medium capitalize transition-colors',
                v === view ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {v}
            </Link>
          ))}
        </div>

        <Button className="ml-auto" onClick={() => plan(days.includes(today) ? today : days.find(inMonth)!)}>
          <Plus />
          {ideas ? 'New idea' : 'Add to-do'}
        </Button>
      </div>

      {/* Stays in reach while scrolling, so the last week is as easy to drop on as the first. */}
      <div className="sticky top-0 z-20 mb-3 rounded-xl border bg-card p-2.5 shadow-sm">
        <div className="flex gap-1 overflow-x-auto scrollbar-thin sm:flex-wrap sm:overflow-visible">
          {CHANNEL_KEYS.map((c) => (
            <button
              key={c} type="button" draggable aria-pressed={picked === c}
              onDragStart={(e) => startDrag(e, { kind: 'new', channel: c })}
              onDragEnd={endDrag}
              onClick={() => setPicked((p) => (p === c ? null : c))}
              className={cn(
                'flex w-[4.1rem] shrink-0 cursor-grab flex-col items-center gap-1 rounded-lg px-1 py-1.5 text-[11px] font-medium transition-all active:cursor-grabbing',
                'hover:bg-accent/60 sm:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                picked === c && 'bg-highlight text-highlight-foreground hover:bg-highlight'
              )}
            >
              <ChannelIcon channel={c} size="lg" />
              {CHANNELS[c].label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 px-1 text-xs text-muted-foreground" aria-live="polite">
          {picked ? (
            `${CHANNELS[picked].label} picked. Now choose a day, or press it again to cancel.`
          ) : (
            <>
              <span className="sm:hidden">Tap a platform, then tap a day.</span>
              <span className="hidden sm:inline">
                {ideas
                  ? 'Drag a platform onto a day to park an idea there. Open an idea to make it a to-do.'
                  : 'Drag a platform onto a day, or click it and then the day. Drag a card to move it.'}
              </span>
            </>
          )}
        </p>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {!ideas && <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by stage">
          {STAGE_KEYS.map((s) => (
            <button
              key={s} type="button" aria-pressed={stage === s}
              onClick={() => setStage((cur) => (cur === s ? null : s))}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors hover:bg-accent/60',
                stage === s ? 'border-foreground bg-accent' : 'bg-card'
              )}
            >
              <span className={cn('h-2 w-2 rounded-full', STAGES[s].dot)} />
              {STAGES[s].label}
              <span className="tabular-nums text-muted-foreground">{count(s)}</span>
            </button>
          ))}
        </div>}

        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          <SearchBox placeholder="Search…" className="sm:w-48" />
          <Select value={channel} onValueChange={setChannel}>
            <SelectTrigger className="w-40" aria-label="Filter by platform"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All platforms</SelectItem>
              {CHANNEL_KEYS.map((c) => <SelectItem key={c} value={c}>{CHANNELS[c].label}</SelectItem>)}
            </SelectContent>
          </Select>
          {canManage && (
            <Select value={person} onValueChange={setPerson}>
              <SelectTrigger className="w-40" aria-label="Show whose calendar"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Everyone</SelectItem>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.id === meId ? 'Mine' : p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {view === 'week' ? (
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-4 2xl:grid-cols-7">
          {days.map((day) => (
            <div
              key={day} {...dayProps(day)}
              className={cn('flex flex-col rounded-xl border bg-card p-2.5 sm:min-h-[15rem]', dayTone(day))}
            >
              <div className="mb-2 flex items-center gap-2">
                <span
                  className={cn(
                    'flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-sm font-semibold tabular-nums',
                    day === today && 'bg-highlight text-highlight-foreground'
                  )}
                >
                  {Number(day.slice(8))}
                </span>
                <span className="text-xs font-medium text-muted-foreground">
                  {day === today ? 'Today' : format(day, { weekday: 'long' })}
                </span>
                <AddButton day={day} onAdd={() => plan(day, picked ? [picked] : undefined)} />
              </div>
              <div className="space-y-1.5">{(byDay.get(day) ?? []).map((t) => card(t, 'full'))}</div>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border bg-border">
            <div className="grid grid-cols-7 gap-px">
              {WEEKDAYS.map((w) => (
                <div key={w} className="bg-card px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <span className="sm:hidden">{w[0]}</span>
                  <span className="hidden sm:inline">{w}</span>
                </div>
              ))}

              {days.map((day) => {
                const list = byDay.get(day) ?? [];
                const extra = list.length - VISIBLE;
                return (
                  // The plain layer keeps see-through tints off the grid lines behind.
                  <div key={day} className="flex min-w-0 bg-card">
                    <div
                      {...dayProps(day)}
                      className={cn(
                        'flex min-h-[4.5rem] w-full min-w-0 flex-col p-1.5 sm:min-h-[9rem]',
                        !inMonth(day) && 'bg-muted/40', dayTone(day)
                      )}
                    >
                      <div className="flex items-center">
                        <span
                          className={cn(
                            'flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-medium tabular-nums',
                            day === today && 'bg-highlight font-semibold text-highlight-foreground',
                            day !== today && !inMonth(day) && 'text-muted-foreground/50'
                          )}
                        >
                          {Number(day.slice(8))}
                        </span>
                        {/* Too narrow for it on a phone, where the day's list has the button. */}
                        <AddButton
                          day={day} className="hidden sm:flex"
                          onAdd={() => plan(day, picked ? [picked] : undefined)}
                        />
                      </div>

                      {/* Titles need room; a phone gets dots and the agenda below instead. */}
                      <div className="mt-1 hidden min-w-0 space-y-1.5 sm:block">
                        {list.slice(0, VISIBLE).map((t) => card(t, 'small'))}
                        {extra > 0 && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setDayList(day); }}
                            onKeyDown={(e) => e.stopPropagation()}
                            className="w-full rounded px-1 py-0.5 text-left text-[11px] font-medium text-muted-foreground hover:text-foreground"
                          >
                            +{extra} more
                          </button>
                        )}
                      </div>

                      {list.length > 0 && (
                        <div className="mt-auto flex flex-wrap gap-0.5 pt-1 sm:hidden" aria-hidden>
                          {list.slice(0, 4).map((t) => (
                            <span
                              key={t.id}
                              className={cn('h-1.5 w-1.5 rounded-full bg-muted-foreground', t.done && 'opacity-40')}
                              style={t.channels[0] && { backgroundColor: CHANNELS[t.channels[0]].color }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* The grid on a phone is dots; this is where the posts are readable. */}
          <div className="mt-5 space-y-4 sm:hidden">
            {agenda.length === 0 ? (
              <p className="text-center text-sm text-muted-foreground">
                {anyFilter ? 'Nothing matches these filters.' : ideas ? 'No ideas this month yet. Tap a day to add one.' : 'Nothing planned this month. Tap a day to add something.'}
              </p>
            ) : agenda.map((day) => (
              <section key={day}>
                <h3 className="mb-1.5 text-xs font-semibold">{longDay(day)}</h3>
                <div className="space-y-1.5">{byDay.get(day)!.map((t) => card(t, 'full'))}</div>
              </section>
            ))}
          </div>
        </>
      )}

      {draft && (
        <PostDialog
          key={`new-${draft.day}-${draft.title ?? ''}`}
          draft={draft} ideas={ideas} people={people} meId={meId}
          onClose={() => setDraft(null)} onDuplicate={setDraft}
        />
      )}
      {openItem && (
        <PostDialog
          key={openItem.id}
          item={openItem} ideas={ideas} people={people} meId={meId}
          onClose={() => setOpenItem(null)}
          onDuplicate={(d) => { setOpenItem(null); setDraft(d); }}
        />
      )}

      <Dialog open={dayList !== null} onOpenChange={(v) => { if (!v) setDayList(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dayList ? longDay(dayList) : ''}</DialogTitle>
            <DialogDescription>
              {!dayList || !byDay.has(dayList)
                ? anyFilter || searchParams.get('q') ? 'Nothing on this day matches your filters.' : 'Nothing on this day yet.'
                : `${byDay.get(dayList)!.length} ${ideas ? 'idea' : 'to-do'}${byDay.get(dayList)!.length === 1 ? '' : 's'} on this day. Open one to change it.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            {(dayList ? byDay.get(dayList) ?? [] : []).map((t) => card(t, 'full'))}
          </div>
          <Button onClick={() => { const d = dayList!; setDayList(null); plan(d); }}>
            <Plus />
            {ideas ? 'Add an idea' : 'Add a to-do'}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function AddButton({ day, onAdd, className }: { day: string; onAdd: () => void; className?: string }) {
  return (
    <button
      type="button" aria-label={`Add to ${longDay(day)}`} title="Add to this day"
      // Adding must not also open the day's list underneath.
      onClick={(e) => { e.stopPropagation(); onAdd(); }}
      onKeyDown={(e) => e.stopPropagation()}
      className={cn(
        'ml-auto flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors',
        'hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
    >
      <Plus className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

/**
 * One post. `small` is the month grid: icon, time and two lines of title.
 * `full` is wherever there is width: the format, stage and notes as well.
 */
function PostCard({
  item, idea, today, size, showOwner, onOpen, onDragStart, onDragEnd,
}: {
  item: PostItem;
  /** Ideas look tentative, and are never late or at a stage. */
  idea: boolean;
  today: string;
  size: 'small' | 'full';
  showOwner: boolean;
  onOpen: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}) {
  const late = !idea && !item.done && item.day !== null && item.day < today;
  const color = item.channels[0] && CHANNELS[item.channels[0]].color;
  const full = size === 'full';
  const icons = item.channels.length ? item.channels : [undefined];
  const room = full ? 5 : 2;

  return (
    // Not a <button>: Firefox will not drag one.
    <div
      role="button" tabIndex={0} draggable={item.canRewrite}
      title={item.canRewrite ? item.title : `${item.title} (planned by ${item.addedBy ?? 'an admin'}, so it cannot be moved)`}
      onDragStart={(e) => { e.stopPropagation(); onDragStart(e); }}
      onDragEnd={onDragEnd}
      // Opening a post must not also start one on its day.
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); }
      }}
      className={cn(
        'relative min-w-0 overflow-hidden rounded-lg border bg-background pl-2 text-left shadow-sm transition-shadow hover:shadow-md',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        idea && 'border-dashed border-foreground/25 shadow-none',
        item.canRewrite && 'cursor-grab active:cursor-grabbing',
        full ? 'p-2.5 pl-3' : 'p-1.5 pl-2',
        item.done && 'opacity-60'
      )}
      // The platform's colour at about a tenth, enough to tell posts apart at a glance.
      style={color ? { backgroundImage: `linear-gradient(${color}1a, ${color}1a)` } : undefined}
    >
      <span
        aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-muted-foreground/40"
        style={color ? { backgroundColor: color } : undefined}
      />
      <div className="flex items-center gap-1">
        {icons.slice(0, room).map((c) => <ChannelIcon key={c ?? 'task'} channel={c} size={full ? 'md' : 'sm'} />)}
        {icons.length > room && <span className="text-[10px] text-muted-foreground">+{icons.length - room}</span>}
        <span className={cn('ml-auto flex items-center gap-1 text-muted-foreground', full ? 'text-xs' : 'text-[10px]')}>
          {item.time && <span className="whitespace-nowrap tabular-nums">{timeLabel(item.time)}</span>}
          {item.done
            ? <Check className="h-3 w-3 text-success" aria-label="Done" />
            : !full && !idea && <span title={STAGES[item.stage].label} className={cn('h-2 w-2 shrink-0 rounded-full', STAGES[item.stage].dot)} />}
        </span>
      </div>
      <p className={cn('mt-1 break-words font-medium', full ? 'line-clamp-3 text-sm leading-snug' : 'line-clamp-2 text-[11px] leading-tight')}>
        {item.title}
      </p>
      {full && item.notes && (
        <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">{item.notes}</p>
      )}
      {(full || late || (showOwner && item.assignee)) && (
        <div className={cn('mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground', full ? 'text-xs' : 'text-[10px]')}>
          {full && !idea && (
            <span className="inline-flex items-center gap-1">
              <span className={cn('h-2 w-2 rounded-full', STAGES[item.stage].dot)} />
              {STAGES[item.stage].label}
            </span>
          )}
          {full && item.format && <span>{item.format}</span>}
          {late && <span className="font-semibold text-destructive">Late</span>}
          {showOwner && item.assignee && (
            full
              ? <span>{item.assignee.name}</span>
              : <span title={item.assignee.name} className="ml-auto rounded-full bg-muted px-1.5 font-semibold">{initials(item.assignee.name)}</span>
          )}
        </div>
      )}
    </div>
  );
}
