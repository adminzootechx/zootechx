'use client';

import { useOptimistic, useRef, useState, useTransition } from 'react';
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
 * The pipeline reads left to right, and the two ways out sit at the end.
 * A lead in Won or Lost has stopped moving, so those columns are visually
 * quieter than the ones that still need work.
 */
const COLUMNS: Array<{ status: LeadStatus; label: string; tone: string }> = [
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
  const [over, setOver] = useState<LeadStatus | null>(null);
  const dragged = useRef<string | null>(null);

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
    <div className="flex gap-3 overflow-x-auto pb-2">
      {COLUMNS.map((column) => {
        const cards = optimistic.filter((l) => l.status === column.status);
        const total = cards.reduce((sum, c) => sum + Number(c.estimatedValue ?? 0), 0);

        return (
          <div
            key={column.status}
            onDragOver={(e) => {
              if (!canUpdate) return;
              e.preventDefault();
              setOver(column.status);
            }}
            onDragLeave={() => setOver((s) => (s === column.status ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              const id = dragged.current ?? e.dataTransfer.getData('text/plain');
              if (id) move(id, column.status);
            }}
            className={cn(
              'flex w-[16.5rem] shrink-0 flex-col rounded-xl border bg-muted/30 transition-colors',
              over === column.status && 'border-primary/60 bg-primary/5'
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

            <div className="flex min-h-[7rem] flex-col gap-2 px-2 pb-2">
              {cards.length === 0 && (
                <p className="px-1 py-6 text-center text-xs text-muted-foreground">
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
                    className={cn(
                      'group rounded-lg border bg-background p-2.5 shadow-sm transition-opacity',
                      canUpdate && 'cursor-grab active:cursor-grabbing',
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
                            {COLUMNS.filter((c) => c.status !== lead.status).map((c) => (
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
