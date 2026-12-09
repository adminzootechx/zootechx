'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, Bell, CheckCheck, FileText, IndianRupee, KeyRound, Receipt, Trash2, UserPlus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { relativeTime, cn } from '@/lib/utils';
import { INVALIDATE_SESSION_URL } from '@/lib/auth-routes';
import { useToast } from '@/components/ui/toast';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

/**
 * Polls every 30s. Deliberately not a WebSocket — that would tie the app to a
 * stateful host and this cadence is well inside the usefulness window for
 * overdue follow-ups and payment confirmations.
 */
export function NotificationBell() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);

  /**
   * Returns false when the session is gone, so the caller can stop polling.
   *
   * A 401 here used to be swallowed like any other failure. A tab left open
   * after the session expired would then poll every 30 seconds for as long as
   * it stayed open — a few thousand refused requests a day — while still
   * showing a bell, a name and a menu, as though someone were signed in.
   */
  const load = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/notifications', { cache: 'no-store' });
      if (res.status === 401) return false;
      if (!res.ok) return true;
      const data = (await res.json()) as { items: NotificationItem[]; unread: number };
      setItems(data.items);
      setUnread(data.unread);
      return true;
    } catch {
      /* offline — try again on the next tick */
      return true;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    // Send the reader down the same path every other expired session takes:
    // the invalidate route clears the cookie and lands on /login?expired=1,
    // which explains itself. Anything less leaves them clicking a dead UI.
    const tick = async () => {
      const alive = await load();
      if (!alive && !cancelled) {
        cancelled = true;
        clearInterval(id);
        window.location.href = INVALIDATE_SESSION_URL;
      }
    };

    void tick();
    const id = setInterval(tick, 30_000);
    const refresh = () => void tick();
    window.addEventListener('notifications:refresh', refresh);
    return () => {
      cancelled = true;
      clearInterval(id);
      window.removeEventListener('notifications:refresh', refresh);
    };
  }, [load]);

  /**
   * Opening the panel counts as seeing what is in it: the badge clears and
   * the server marks them read. Items keep their "new" look until the panel
   * closes, so the reader can still tell what just arrived.
   */
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const onOpenChange = (open: boolean) => {
    if (open) {
      setFresh(new Set(items.filter((i) => !i.isRead).map((i) => i.id)));
      if (unread > 0) {
        setUnread(0);
        void fetch('/api/notifications', { method: 'POST' });
      }
    } else {
      setFresh(new Set());
      setItems((prev) => prev.map((i) => ({ ...i, isRead: true })));
    }
  };

  // Deleted but still inside the undo window; kept out even when a poll
  // brings them back.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const { undoable } = useToast();
  const remove = (n: NotificationItem) => {
    setHidden((h) => new Set(h).add(n.id));
    const unhide = () => setHidden((h) => { const next = new Set(h); next.delete(n.id); return next; });
    undoable({
      title: 'Notification deleted',
      run: async () => {
        const res = await fetch(`/api/notifications?id=${encodeURIComponent(n.id)}`, { method: 'DELETE' });
        return res.ok ? { ok: true } : { ok: false, error: 'The notification could not be deleted.' };
      },
      onUndo: unhide,
      onError: unhide,
      onDone: () => { setItems((prev) => prev.filter((i) => i.id !== n.id)); unhide(); },
    });
  };

  const visible = items.filter((n) => !hidden.has(n.id));
  const newOnes = visible.filter((n) => fresh.has(n.id) || !n.isRead);
  const earlier = visible.filter((n) => !fresh.has(n.id) && n.isRead);

  const row = (n: NotificationItem) => {
    const isNew = fresh.has(n.id) || !n.isRead;
    const { icon: Icon, tone } = iconFor(n.type);
    const content = (
      <div className="flex gap-3">
        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', tone)}>
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <p className="line-clamp-2 flex-1 text-sm font-medium leading-snug">{n.title}</p>
            {isNew && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="New" />}
          </div>
          {n.body && <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{n.body}</p>}
          <p className="mt-1.5 text-[11px] text-muted-foreground">{relativeTime(n.createdAt)}</p>
        </div>
      </div>
    );
    // The delete button sits beside the link, not inside it, so pressing it
    // can never open the record.
    return (
      <div
        key={n.id}
        className={cn('group/n relative rounded-xl px-3 py-3 transition-colors hover:bg-accent/60', isNew && 'bg-primary/[0.06]')}
      >
        {n.linkUrl ? (
          <Link href={n.linkUrl} onClick={() => { setOpen(false); onOpenChange(false); }} className="block pr-6">{content}</Link>
        ) : (
          <div className="pr-6">{content}</div>
        )}
        <button
          type="button"
          aria-label="Delete notification"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); remove(n); }}
          className="absolute bottom-2.5 right-2.5 rounded-md p-1.5 text-muted-foreground opacity-0 transition hover:bg-background hover:text-destructive focus-visible:opacity-100 group-hover/n:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  const section = (label: string, list: NotificationItem[]) =>
    list.length > 0 && (
      <div className="space-y-1">
        <p className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {list.map(row)}
      </div>
    );

  return (
    <DropdownMenu open={open} onOpenChange={(v) => { setOpen(v); onOpenChange(v); }}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell className="h-4 w-4" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-[24rem] max-w-[calc(100vw-1.5rem)] rounded-2xl p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <span className="text-sm font-semibold">Notifications</span>
          {fresh.size > 0 && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
              {fresh.size} new
            </span>
          )}
        </div>
        <div className="max-h-[28rem] overflow-y-auto p-2 scrollbar-thin">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-3 py-10 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                <CheckCheck className="h-5 w-5 text-muted-foreground" />
              </span>
              <p className="text-sm text-muted-foreground">You&apos;re all caught up.</p>
            </div>
          ) : (
            <>
              {section('New', newOnes)}
              {section(newOnes.length ? 'Earlier' : 'Recent', earlier)}
            </>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function iconFor(type: string): { icon: typeof Bell; tone: string } {
  switch (type) {
    case 'PAYMENT_RECEIVED': return { icon: IndianRupee, tone: 'bg-success/15 text-success' };
    case 'PAYMENT_FAILED':
    case 'INVOICE_OVERDUE':
    case 'FOLLOWUP_OVERDUE': return { icon: AlertTriangle, tone: 'bg-destructive/10 text-destructive' };
    case 'INVOICE_SENT': return { icon: Receipt, tone: 'bg-primary/10 text-primary' };
    case 'SOW_SIGNED':
    case 'SOW_VIEWED': return { icon: FileText, tone: 'bg-primary/10 text-primary' };
    case 'LEAD_ASSIGNED':
    case 'LEAD_SYNCED': return { icon: UserPlus, tone: 'bg-warning/15 text-warning' };
    case 'TASK_ASSIGNED':
    case 'MILESTONE_COMPLETED': return { icon: CheckCheck, tone: 'bg-success/15 text-success' };
    case 'CREDENTIAL_REVEALED': return { icon: KeyRound, tone: 'bg-destructive/10 text-destructive' };
    default: return { icon: Bell, tone: 'bg-muted text-foreground' };
  }
}
