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
  codes,
  variant = 'field',
  'aria-label': ariaLabel = 'Currency',
}: {
  value: string;
  onChange: (code: string) => void;
  id?: string;
  className?: string;
  /** Limit the choice, e.g. billing's INR and USD. */
  codes?: readonly string[];
  /** 'addon' draws it as the left half of a joined money field. */
  variant?: 'field' | 'addon';
  'aria-label'?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const touchY = React.useRef(0);
  const listId = React.useId();

  const results = React.useMemo(
    () => searchCurrencies(query).filter((c) => !codes || codes.includes(c.code)),
    [query, codes]
  );
  const short = Boolean(codes && codes.length <= 6);
  const searching = query.trim().length > 0;
  const firstOther = results.findIndex((c) => !c.popular);

  React.useEffect(() => {
    if (!open) return;
    setQuery('');
    // Start on the current currency so Enter keeps it.
    setActive(Math.max(0, searchCurrencies('').filter((c) => !codes || codes.includes(c.code)).findIndex((c) => c.code === value)));
  }, [open, value, codes]);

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
            variant === 'addon'
              ? 'flex h-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-l-md border-r border-input bg-muted/50 px-3 text-sm hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              : 'flex h-9 w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-ring',
            className
          )}
        >
          {variant === 'addon' ? (
            <span>
              {currencySymbol(value) && <span className="mr-1.5 text-muted-foreground">{currencySymbol(value)}</span>}
              <span className="font-medium">{value}</span>
            </span>
          ) : (
            <span className="truncate">
              <span className="font-medium">{value}</span>
              <span className="ml-1.5 text-muted-foreground">{currencyName(value)}</span>
            </span>
          )}
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          side="bottom"
          sideOffset={4}
          collisionPadding={12}
          className="z-50 flex w-72 select-none flex-col overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md"
          style={{ maxHeight: 'min(22rem, var(--radix-popover-content-available-height))' }}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const el = e.currentTarget as HTMLElement;
            (el.querySelector('input') ?? el.querySelector<HTMLElement>('[role="listbox"]'))?.focus();
          }}
        >
          {!short && <div className="flex shrink-0 items-center gap-2 border-b px-3">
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
          </div>}
          <div ref={listRef} id={listId} role="listbox" aria-label="Currencies" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
            // Inside a dialog the page's scroll lock swallows the wheel, so
            // scroll the list by hand.
            onWheel={(e) => { e.currentTarget.scrollTop += e.deltaY; }}
            onTouchStart={(e) => { touchY.current = e.touches[0].clientY; }}
            onTouchMove={(e) => {
              const y = e.touches[0].clientY;
              e.currentTarget.scrollTop += touchY.current - y;
              touchY.current = y;
            }} tabIndex={short ? 0 : -1} onKeyDown={short ? onKeyDown : undefined}>
            {results.length === 0 && (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">No currency matches “{query}”.</p>
            )}
            {results.map((c, i) => (
              <React.Fragment key={c.code}>
                {!searching && !short && i === 0 && <GroupLabel>Popular</GroupLabel>}
                {!searching && !short && i === firstOther && <GroupLabel>All currencies</GroupLabel>}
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
                  <span className="w-6 shrink-0 truncate text-center text-muted-foreground">{currencySymbol(c.code)}</span>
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

/** "₹", "$", "€"… or the code itself when there is no short sign. */
export function currencySymbol(code: string): string {
  try {
    const part = new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0).find((p) => p.type === 'currency');
    // No short sign (AED, CHF…): show nothing rather than the code twice.
    return part && part.value !== code ? part.value : '';
  } catch {
    return code;
  }
}

/**
 * An amount with its currency joined on the left, as one field. Pass
 * `codes` to limit the choice, or `fixed` when the currency cannot change.
 */
export function MoneyInput({
  currency, onCurrencyChange, codes, fixed, fixedNote, className, ...input
}: {
  currency: string;
  onCurrencyChange?: (code: string) => void;
  codes?: readonly string[];
  /** Shown but not changeable, e.g. a tax invoice is always in INR. */
  fixed?: boolean;
  fixedNote?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
}) {
  return (
    <div
      className={cn(
        'flex h-9 w-full items-stretch rounded-md border border-input bg-background shadow-sm focus-within:ring-2 focus-within:ring-ring',
        className
      )}
    >
      {fixed || !onCurrencyChange ? (
        <span
          title={fixedNote}
          className="flex shrink-0 items-center gap-1.5 rounded-l-md border-r border-input bg-muted/50 px-3 text-sm"
        >
          {currencySymbol(currency) && <span className="text-muted-foreground">{currencySymbol(currency)}</span>}
          <span className="font-medium">{currency}</span>
        </span>
      ) : (
        <CurrencyPicker value={currency} onChange={onCurrencyChange} codes={codes} variant="addon" />
      )}
      <input
        inputMode="decimal"
        {...input}
        className="min-w-0 flex-1 rounded-r-md bg-transparent px-3 text-sm tabular-nums outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}
