import type { Currency } from '@prisma/client';

/**
 * Who a proposal is addressed to.
 *
 * A proposal is written for whoever might sign it, and until they sign, that is
 * a lead. Signing is what creates the client — so everything that renders,
 * sends or prices a proposal has to work from either side without caring which.
 *
 * Only the fields a proposal actually uses are here. A lead has no legal name,
 * GSTIN or billing address, and it does not need them: those belong on a tax
 * invoice, which cannot exist before there is a client to send one to.
 */
export interface SowParty {
  name: string;
  /** A lead has no separate registered name, so this falls back to `name`. */
  legalName: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  stateCode: string | null;
  currency: Currency;
  /** True once the proposal belongs to a client, i.e. after signature. */
  isClient: boolean;
  /** Where to link in the app — a client record, or the lead it came from. */
  href: string | null;
}

interface Clientish {
  id?: string;
  name: string;
  legalName?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  stateCode?: string | null;
  currency?: Currency;
}

interface Leadish {
  id?: string;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  stateCode?: string | null;
  currency?: Currency;
}

export function sowParty(sow: {
  client?: Clientish | null;
  lead?: Leadish | null;
  currency?: Currency;
}): SowParty {
  if (sow.client) {
    const c = sow.client;
    return {
      name: c.name,
      legalName: c.legalName || c.name,
      email: c.email ?? null,
      phone: c.phone ?? null,
      city: c.city ?? null,
      stateCode: c.stateCode ?? null,
      currency: c.currency ?? sow.currency ?? 'INR',
      isClient: true,
      href: c.id ? `/clients/${c.id}` : null,
    };
  }

  if (sow.lead) {
    const l = sow.lead;
    // A proposal goes to a business, so the company name leads when there is
    // one; the person's name is the fallback and often the only thing there.
    const name = l.company?.trim() || l.name;
    return {
      name,
      legalName: name,
      email: l.email ?? null,
      phone: l.phone ?? null,
      city: l.city ?? null,
      stateCode: l.stateCode ?? null,
      currency: l.currency ?? sow.currency ?? 'INR',
      isClient: false,
      href: l.id ? `/leads/${l.id}` : null,
    };
  }

  // The database CHECK makes this unreachable for a stored row; it is here so
  // callers get a usable object rather than a crash if one ever slips through.
  return {
    name: 'Unknown',
    legalName: 'Unknown',
    email: null,
    phone: null,
    city: null,
    stateCode: null,
    currency: sow.currency ?? 'INR',
    isClient: false,
    href: null,
  };
}
