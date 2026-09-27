'use client';

import type React from 'react';
import { useRouter } from 'next/navigation';
import { TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

/** Anything that already does something when clicked keeps that job. */
const INTERACTIVE = 'a, button, input, select, textarea, label, [role="button"], [role="checkbox"], [role="menuitem"]';

/**
 * Makes a whole row, card or list item open its record wherever it is
 * clicked, not only on the name.
 *
 * The name keeps its real link, so keyboard users still tab to it and a
 * screen reader still announces a link — a focusable row would break table
 * navigation for both. This is a mouse layer over that: it steps aside for
 * buttons and links inside, for a drag that was selecting text to copy, and it
 * honours Cmd/Ctrl-click and middle-click for a new tab.
 */
export function useRowLink(href: string) {
  return rowLinkHandlers(useRouter(), href);
}

/**
 * The handlers without the hook, for rows drawn inside a loop — where calling
 * useRouter once per row would break the rules of hooks.
 */
export function rowLinkHandlers(router: ReturnType<typeof useRouter>, href: string) {
  const open = (newTab: boolean) =>
    newTab ? window.open(href, '_blank', 'noopener') : router.push(href);

  return {
    onClick: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
      if (window.getSelection()?.toString()) return;
      open(e.metaKey || e.ctrlKey);
    },
    onAuxClick: (e: React.MouseEvent) => {
      if (e.button !== 1 || (e.target as HTMLElement).closest(INTERACTIVE)) return;
      e.preventDefault();
      open(true);
    },
    onMouseEnter: () => router.prefetch(href),
  };
}

export function ClickableRow({
  href, className, children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <TableRow className={cn('cursor-pointer', className)} {...useRowLink(href)}>
      {children}
    </TableRow>
  );
}

/**
 * The same, for a card or list item. With no href it is a plain box — a row
 * with nowhere to go should not look like it goes somewhere.
 */
export function Clickable({
  href, className, children,
}: {
  href?: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  if (!href) return <div className={className}>{children}</div>;
  return <LinkedBox href={href} className={className}>{children}</LinkedBox>;
}

function LinkedBox({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('cursor-pointer', className)} {...useRowLink(href)}>
      {children}
    </div>
  );
}
