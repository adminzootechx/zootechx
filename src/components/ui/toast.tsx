'use client';

import * as React from 'react';
import { CheckCircle2, AlertTriangle, Info, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

type ToastVariant = 'default' | 'success' | 'error' | 'warning';

interface Toast {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  /** Set on an undo toast: how long it waits, in ms. */
  undoMs?: number;
}

type RunResult = { ok: boolean; error?: string };

export interface UndoableOptions {
  title: string;
  /** The real delete. Runs only once the undo window has passed. */
  run: () => Promise<RunResult>;
  /** After Undo: put back whatever was hidden. */
  onUndo?: () => void;
  /** After the delete went through. */
  onDone?: () => void;
  /** After the delete failed on the server: put things back too. */
  onError?: () => void;
  seconds?: number;
}

interface ToastContextValue {
  toast: (t: Omit<Toast, 'id' | 'variant'> & { variant?: ToastVariant }) => void;
  /**
   * Show "<title> · Undo" and hold the delete back until the window passes.
   * Nothing is removed on the server unless the reader lets it run out.
   */
  undoable: (o: UndoableOptions) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

const ICONS: Record<ToastVariant, React.ComponentType<{ className?: string }>> = {
  default: Info,
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
};

const STYLES: Record<ToastVariant, string> = {
  default: 'border-border',
  success: 'border-success/40 [&_svg]:text-success',
  error: 'border-destructive/40 [&_svg]:text-destructive',
  warning: 'border-warning/40 [&_svg]:text-warning',
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);

  const dismiss = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = React.useCallback<ToastContextValue['toast']>((input) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, variant: 'default', ...input }]);
    // Errors linger longer — the user may need to read the reason.
    setTimeout(() => dismiss(id), input.variant === 'error' ? 8000 : 4500);
  }, [dismiss]);

  const undoHandlers = React.useRef(new Map<string, () => void>());
  // Deletes still waiting out their undo window, by toast id.
  const pending = React.useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; commit: () => void }>());

  const undoable = React.useCallback<ToastContextValue['undoable']>((o) => {
    const id = Math.random().toString(36).slice(2);
    const ms = (o.seconds ?? 6) * 1000;
    const commit = () => {
      pending.current.delete(id);
      dismiss(id);
      void o.run().then((res) => {
        if (res.ok) o.onDone?.();
        else {
          o.onError?.();
          toast({ title: 'Could not delete', description: res.error, variant: 'error' });
        }
      }).catch(() => {
        o.onError?.();
        toast({ title: 'Could not delete', description: 'Check your connection and try again.', variant: 'error' });
      });
    };
    pending.current.set(id, { timer: setTimeout(commit, ms), commit });
    setToasts((prev) => [...prev, { id, title: o.title, variant: 'default', undoMs: ms }]);
    undoHandlers.current.set(id, () => {
      const p = pending.current.get(id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.current.delete(id);
      dismiss(id);
      o.onUndo?.();
    });
  }, [dismiss, toast]);

  // Leaving the page should not silently cancel what was deleted: send any
  // waiting deletes on their way first.
  React.useEffect(() => {
    const flush = () => {
      for (const p of pending.current.values()) { clearTimeout(p.timer); p.commit(); }
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  return (
    <ToastContext.Provider value={{ toast, undoable }}>
      {children}
      <style>{'@keyframes toast-countdown{from{transform:scaleX(1)}to{transform:scaleX(0)}}'}</style>
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-full max-w-sm flex-col gap-2">
        {toasts.map((t) => {
          const Icon = ICONS[t.variant];
          return (
            <div
              key={t.id}
              role="status"
              className={cn(
                'pointer-events-auto flex animate-fade-in items-start gap-3 rounded-lg border bg-card p-4 shadow-lg',
                STYLES[t.variant]
              )}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{t.title}</p>
                {t.description && (
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">{t.description}</p>
                )}
                {t.undoMs && (
                  <div className="mt-2 h-0.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full origin-left bg-foreground/40" style={{ animation: `toast-countdown ${t.undoMs}ms linear forwards` }} />
                  </div>
                )}
              </div>
              {t.undoMs && (
                <button
                  onClick={() => undoHandlers.current.get(t.id)?.()}
                  className="shrink-0 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-accent"
                >
                  Undo
                </button>
              )}
              <button
                onClick={() => dismiss(t.id)}
                className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                aria-label="Dismiss"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

/**
 * Hide the list row a delete button sits in while its undo window runs, and
 * bring it back on Undo. The row is the nearest [data-undo-row], li or tr.
 */
export function rowFor(el: HTMLElement | null) {
  const row = el?.closest<HTMLElement>('[data-undo-row], li, tr') ?? null;
  return {
    hide: () => { if (row) row.style.display = 'none'; },
    show: () => { if (row) row.style.display = ''; },
  };
}
