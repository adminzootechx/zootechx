/**
 * Case-insensitive "contains", for any Prisma string field, nullable or not.
 *
 * Pages combine this with their scope filter under AND, never by spreading an
 * OR next to it: a scope that ever uses OR itself would otherwise be silently
 * replaced by the search, and a Sales user would see everyone's records.
 */
export function matches(q: string): { contains: string; mode: 'insensitive' } {
  return { contains: q, mode: 'insensitive' };
}

/** The trimmed query, or undefined when there is nothing to search for. */
export function searchTerm(raw: string | undefined): string | undefined {
  const q = raw?.trim();
  return q ? q.slice(0, 100) : undefined;
}
