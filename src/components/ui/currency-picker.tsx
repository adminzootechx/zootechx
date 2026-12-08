'use client';

import * as React from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { currencyName, searchCurrencies } from '@/lib/currencies';

/**
 * A currency field you can type into: popular currencies first, then every
 * other one A to Z, filtered by code or name as you type.
 */
export function CurrencyPicker({
  value,
  onChange,
  id,
  className,
  'aria-label': ariaLabel = 'Currency',
}: {
  value: string;
  onChange: (code: string) => void;
  id?: string;
  className?: string;
  'aria-label'?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const listId = React.useId();

  const results = React.useMemo(() => searchCurrencies(query), [query]);
  const searching = query.trim().length > 0;
  const firstOther = results.findIndex((c) => !c.popular);

  React.useEffect(() => {
    if (!open) return;
    setQuery('');
    // Start on the current currency so Enter keeps it.
    setActive(Math.max(0, searchCurrencies('').findIndex((c) => c.code === value)));
  }, [open, value]);

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (code: string) => {
    onChange(code);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = results[active];
      if (pick) choose(pick.code);
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          id={id}
          aria-label={`${ariaLabel}: ${value} ${currencyName(value)}`}
          className={cn(
            'flex h-9 w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring',
            className
          )}
        >
          <span className="truncate">
            <span className="font-medium">{value}</span>
            <span className="ml-1.5 hidden text-muted-foreground lg:inline">{currencyName(value)}</span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={4}
          className="z-50 w-72 overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).querySelector('input')?.focus();
          }}
        >
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={onKeyDown}
              placeholder="Search currency or code"
              aria-label="Search currencies"
              aria-controls={listId}
              aria-activedescendant={results[active] ? `${listId}-${results[active].code}` : undefined}
              role="combobox"
              aria-expanded
              className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div ref={listRef} id={listId} role="listbox" aria-label="Currencies" className="max-h-72 overflow-y-auto p-1">
            {results.length === 0 && (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">No currency matches “{query}”.</p>
            )}
            {results.map((c, i) => (
              <React.Fragment key={c.code}>
                {!searching && i === 0 && <GroupLabel>Popular</GroupLabel>}
                {!searching && i === firstOther && <GroupLabel>All currencies</GroupLabel>}
                <div
                  id={`${listId}-${c.code}`}
                  role="option"
                  aria-selected={c.code === value}
                  data-index={i}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(c.code)}
                  className={cn(
                    'flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
                    i === active && 'bg-accent text-accent-foreground'
                  )}
                >
                  <span className="w-10 shrink-0 font-medium tabular-nums">{c.code}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{c.name}</span>
                  {c.code === value && <Check className="h-4 w-4 shrink-0" />}
                </div>
              </React.Fragment>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return <p className="px-2 pb-1 pt-2 text-xs font-medium text-muted-foreground">{children}</p>;
}
