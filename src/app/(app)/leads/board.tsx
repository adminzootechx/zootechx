'use client';

import { useCallback, useEffect, useOptimistic, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, CalendarClock, GripVertical, IndianRupee } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { updateLeadAction } from '@/server/actions/crm';
import { cn } from '@/lib/utils';
import { rowLinkHandlers } from '@/components/ui/clickable-row';
import type { LeadStatus } from '@prisma/client';

export interface BoardLead {
  id: string;
  name: string;
  company: string | null;
  status: LeadStatus;
  ownerName: string | null;
  /** Plain digits; formatted here so the server sends no Decimal. */
  estimatedValue: string | null;
  currency: string;
  nextFollowUpAt: string | null;
  converted: boolean;
}

/**
 * Three columns, not eight.
 *
 * The early statuses share one column because the difference between New and
 * Qualified is not worth a drag across the screen, and Won, Lost and Dormant
 * are outcomes rather than stages — a lead sitting in them has stopped moving.
 * Both are still reachable from the card's menu, which lists every stage.
 *
 * `holds` is what the column shows; `dropTo` is what a card dropped on it
 * becomes.
 */
const COLUMNS: Array<{
  label: string; tone: string; dropTo: LeadStatus; holds: LeadStatus[];
}> = [
  { label: 'Lead', tone: 'bg-sky-500', dropTo: 'QUALIFIED', holds: ['NEW', 'CONTACTED', 'QUALIFIED'] },
  { label: 'Negotiation', tone: 'bg-orange-500', dropTo: 'NEGOTIATION', holds: ['NEGOTIATION'] },
  { label: 'Proposal', tone: 'bg-amber-500', dropTo: 'PROPOSAL_SENT', holds: ['PROPOSAL_SENT'] },
];

/** Every stage, for the card menu — including the ones with no column. */
const ALL_STAGES: Array<{ status: LeadStatus; label: string; tone: string }> = [
  { status: 'NEW', label: 'New', tone: 'bg-sky-500' },
  { status: 'CONTACTED', label: 'Contacted', tone: 'bg-indigo-500' },
  { status: 'QUALIFIED', label: 'Qualified', tone: 'bg-violet-500' },
  { status: 'PROPOSAL_SENT', label: 'Proposal sent', tone: 'bg-amber-500' },
  { status: 'NEGOTIATION', label: 'Negotiation', tone: 'bg-orange-500' },
  { status: 'WON', label: 'Won', tone: 'bg-emerald-500' },
  { status: 'LOST', label: 'Lost', tone: 'bg-rose-500' },
  { status: 'DORMANT', label: 'Dormant', tone: 'bg-muted-foreground' },
];

const money = (value: string | null, currency: string) => {
  if (!value) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return null;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency, maximumFractionDigits: 0,
  }).format(n);
};

export function LeadBoard({ leads, canUpdate }: { leads: BoardLead[]; canUpdate: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [, startTransition] = useTransition();

  // The card lands in the new column on drop rather than after the round trip;
  // a stage change that visibly lags feels like it did not register.
  const [optimistic, moveOptimistic] = useOptimistic(
    leads,
    (current: BoardLead[], move: { id: string; status: LeadStatus }) =>
      current.map((l) => (l.id === move.id ? { ...l, status: move.status } : l))
  );

  const [dragging, setDragging] = useState<string | null>(null);
  // Keyed by column label now that a column is a group rather than one status.
  const [over, setOver] = useState<string | null>(null);
  const dragged = useRef<string | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const velocity = useRef(0);
  const frame = useRef<number | null>(null);

  const stopScroll = useCallback(() => {
    velocity.current = 0;
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current);
      frame.current = null;
    }
  }, []);

  /**
   * A column off the side of the board is otherwise unreachable: the pointer is
   * holding a card, so the wheel and the scrollbar are both out of reach. Hold
   * the card near an edge and the board comes to it, faster the closer you get.
   */
  const edgeScroll = useCallback((pointerX: number) => {
    const el = scroller.current;
    if (!el) return;

    const EDGE = 110; // px of hot zone at each end
    const MAX = 22;   // px per frame at the very edge
    const { left, right } = el.getBoundingClientRect();

    const depth =
      pointerX < left + EDGE ? pointerX - (left + EDGE)
      : pointerX > right - EDGE ? pointerX - (right - EDGE)
      : 0;

    velocity.current = depth === 0
      ? 0
      : Math.sign(depth) * Math.min(MAX, (Math.abs(depth) / EDGE) * MAX);

    if (velocity.current !== 0 && frame.current === null) {
      const step = () => {
        const node = scroller.current;
        if (!node || velocity.current === 0) {
          frame.current = null;
          return;
        }
        node.scrollLeft += velocity.current;
        frame.current = requestAnimationFrame(step);
      };
      frame.current = requestAnimationFrame(step);
    }
  }, []);

  // A drop or a cancelled drag can land anywhere on the page, so the stop has
  // to be heard from anywhere too — otherwise the board keeps sliding.
  useEffect(() => {
    window.addEventListener('dragend', stopScroll);
    window.addEventListener('drop', stopScroll);
    return () => {
      window.removeEventListener('dragend', stopScroll);
      window.removeEventListener('drop', stopScroll);
      stopScroll();
    };
  }, [stopScroll]);

  const move = (id: string, status: LeadStatus) => {
    const lead = optimistic.find((l) => l.id === id);
    if (!lead || lead.status === status) return;

    startTransition(async () => {
      moveOptimistic({ id, status });
      const res = await updateLeadAction(id, { status });
      if (!res.ok) {
        toast({ title: 'Could not move the lead', description: res.error, variant: 'error' });
      }
      // Refresh either way: on success to confirm, on failure to undo.
      router.refresh();
    });
  };

  return (
    <div
      ref={scroller}
      onDragOver={(e) => { if (canUpdate) edgeScroll(e.clientX); }}
      onDragLeave={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
          stopScroll();
        }
      }}
      className="flex min-h-[60vh] items-stretch gap-4 overflow-x-auto pb-2"
    >
      {COLUMNS.map((column) => {
        const cards = optimistic.filter((l) => column.holds.includes(l.status));
        const total = cards.reduce((sum, c) => sum + Number(c.estimatedValue ?? 0), 0);

        return (
          <div
            key={column.label}
            onDragOver={(e) => {
              if (!canUpdate) return;
              e.preventDefault();
              setOver(column.label);
            }}
            onDragLeave={() => setOver((s) => (s === column.label ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = dragged.current ?? e.dataTransfer.getData('text/plain');
              if (!id) return;
              // Already somewhere in this column: dropping it here means
              // nothing, and quietly promoting a New lead to Qualified because
              // it was nudged is a change nobody asked for.
              const lead = optimistic.find((l) => l.id === id);
              if (lead && column.holds.includes(lead.status)) return;
              move(id, column.dropTo);
            }}
            className={cn(
              // Three columns share the width rather than sitting at a fixed
              // 264px with the rest of a wide screen left empty. The min-width
              // is what makes them scroll sideways on a phone instead of
              // crushing together.
              'flex min-w-[16rem] flex-1 flex-col rounded-xl border bg-muted/30 transition-colors',
              over === column.label && 'border-primary/60 bg-primary/5'
            )}
          >
            <div className="flex items-center gap-2 px-3 py-2.5">
              <span className={cn('h-2 w-2 shrink-0 rounded-full', column.tone)} />
              <span className="text-sm font-medium">{column.label}</span>
              <span className="text-xs text-muted-foreground">{cards.length}</span>
              {total > 0 && (
                <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
                  {money(String(total), cards[0]?.currency ?? 'INR')}
                </span>
              )}
            </div>

            <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
              {cards.length === 0 && (
                <p className="m-auto px-1 py-6 text-center text-xs text-muted-foreground">
                  {canUpdate ? 'Drop a lead here' : 'Nothing here'}
                </p>
              )}

              {cards.map((lead) => {
                const overdue = lead.nextFollowUpAt && new Date(lead.nextFollowUpAt) < new Date();
                const value = money(lead.estimatedValue, lead.currency);

                return (
                  <div
                    key={lead.id}
                    draggable={canUpdate}
                    onDragStart={(e) => {
                      dragged.current = lead.id;
                      setDragging(lead.id);
                      e.dataTransfer.setData('text/plain', lead.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => { dragged.current = null; setDragging(null); }}
                    // A click opens the lead; a drag moves it. The browser never
                    // fires a click at the end of a drag, so the two cannot clash.
                    {...rowLinkHandlers(router, `/leads/${lead.id}`)}
                    className={cn(
                      'group rounded-lg border bg-background p-2.5 shadow-sm transition-opacity hover:border-foreground/20',
                      canUpdate ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
                      dragging === lead.id && 'opacity-40'
                    )}
                  >
                    <div className="flex items-start gap-1.5">
                      {canUpdate && (
                        <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground/50" />
                      )}
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/leads/${lead.id}`}
                          className="block truncate text-sm font-medium hover:underline"
                        >
                          {lead.name}
                        </Link>
                        {lead.company && (
                          <p className="truncate text-xs text-muted-foreground">{lead.company}</p>
                        )}
                      </div>

                      {/* Dragging needs a mouse. This is the same move by keyboard or thumb. */}
                      {canUpdate && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                              aria-label={`Move ${lead.name} to another stage`}
                            >
                              <span aria-hidden className="text-base leading-none">⋯</span>
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            {ALL_STAGES.filter((c) => c.status !== lead.status).map((c) => (
                              <DropdownMenuItem key={c.status} onClick={() => move(lead.id, c.status)}>
                                <span className={cn('mr-2 h-2 w-2 rounded-full', c.tone)} />
                                {c.label}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>

                    {(value || lead.ownerName || overdue || lead.converted) && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-0.5 text-[11px] text-muted-foreground">
                        {value && (
                          <span className="inline-flex items-center gap-0.5 tabular-nums">
                            <IndianRupee className="h-3 w-3" />
                            {value.replace('₹', '')}
                          </span>
                        )}
                        {lead.ownerName && <span className="truncate">{lead.ownerName}</span>}
                        {overdue && (
                          <span className="inline-flex items-center gap-0.5 text-destructive">
                            <AlertCircle className="h-3 w-3" />
                            Follow-up due
                          </span>
                        )}
                        {!overdue && lead.nextFollowUpAt && (
                          <span className="inline-flex items-center gap-0.5">
                            <CalendarClock className="h-3 w-3" />
                            {new Date(lead.nextFollowUpAt).toLocaleDateString('en-IN', {
                              day: 'numeric', month: 'short',
                            })}
                          </span>
                        )}
                        {lead.converted && <span className="text-emerald-600">Client</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
