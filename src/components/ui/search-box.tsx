'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * A search field that filters the page it sits on through `?q=`.
 *
 * The query lives in the URL so a filtered view can be refreshed, bookmarked
 * or sent to someone. It replaces rather than pushes history — otherwise every
 * pause while typing becomes a Back-button stop — and it drops `page`, since
 * page 3 of the old results means nothing for the new ones.
 */
export function SearchBox({
  placeholder = 'Search…',
  className,
}: {
  placeholder?: string;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = searchParams.get('q') ?? '';
  const [query, setQuery] = useState(current);

  useEffect(() => {
    if (query.trim() === current) return;
    const timer = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (query.trim()) params.set('q', query.trim());
      else params.delete('q');
      params.delete('page');
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }, 350);
    return () => clearTimeout(timer);
  }, [query, current, pathname, router, searchParams]);

  return (
    <div className={cn('relative w-full sm:max-w-xs', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        name="q"
        value={query}
        // Password managers fill the saved email into whichever text box sits
        // nearest a password field. Nobody types into a box without focus, so
        // a change that arrives that way is dropped.
        onChange={(e) => {
          if (document.activeElement === e.target) setQuery(e.target.value);
        }}
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        placeholder={placeholder}
        aria-label={placeholder}
        className="pl-9 pr-8 [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <button
          type="button"
          onClick={() => setQuery('')}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
