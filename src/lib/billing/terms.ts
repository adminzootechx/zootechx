/**
 * The late-payment sentence is no longer printed on invoices or proformas.
 *
 * It is taken out when the document is shown, not from the database: terms are
 * copied onto each invoice as it is raised, and an issued invoice's stored
 * record is never edited. Any other terms are kept as written.
 */
const DUE_LINE =
  /Payment\s+(?:is\s+)?due\s+within\s+\d+\s+days(?:\s+of\s+invoice\s+date)?\.\s*Interest\s*@\s*\d+(?:\.\d+)?\s*%\s*p\.a\.\s*(?:applies\s+)?(?:on|to)\s+overdue\s+amounts\./gi;

export function printableTerms(terms: string | null | undefined): string | null {
  const rest = (terms ?? '').replace(DUE_LINE, '').trim();
  return rest || null;
}
