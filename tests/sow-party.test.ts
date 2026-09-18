import { describe, it, expect } from 'vitest';
import { sowParty } from '@/lib/sow/party';
import { sowSchema } from '@/lib/validators';

/**
 * A proposal is written for whoever might sign it, and until they sign, that is
 * a lead. Signing is what creates the client — so nothing appears in the client
 * directory, the reports or the portal until somebody has agreed to something.
 */
describe('who a proposal is addressed to', () => {
  const lead = {
    id: 'l1', name: 'Rohit', company: 'FINTECH',
    email: 'rohit@example.com', phone: '9000000000',
    city: 'Mumbai', stateCode: '27', currency: 'INR' as const,
  };

  it('prefers the company name, because a proposal goes to a business', () => {
    const party = sowParty({ lead });
    expect(party.name).toBe('FINTECH');
    expect(party.isClient).toBe(false);
    expect(party.href).toBe('/leads/l1');
  });

  it('falls back to the person when there is no company', () => {
    expect(sowParty({ lead: { ...lead, company: null } }).name).toBe('Rohit');
    expect(sowParty({ lead: { ...lead, company: '   ' } }).name).toBe('Rohit');
  });

  it('carries the contact details the proposal needs to be sent', () => {
    const party = sowParty({ lead });
    expect(party.email).toBe('rohit@example.com');
    expect(party.stateCode).toBe('27');
  });

  /**
   * A lead has no registered name — that is asked for when a client is created.
   * The document still has to print something, so it prints the name it has.
   */
  it('uses the name as the legal name for a lead', () => {
    expect(sowParty({ lead }).legalName).toBe('FINTECH');
  });

  it('switches to the client once there is one', () => {
    const party = sowParty({
      client: { id: 'c1', name: 'FINTECH', legalName: 'Fintech Solutions Pvt Ltd', email: 'ap@fintech.in' },
      lead,
    });
    expect(party.name).toBe('FINTECH');
    expect(party.legalName).toBe('Fintech Solutions Pvt Ltd');
    expect(party.isClient).toBe(true);
    expect(party.href).toBe('/clients/c1');
  });

  it('does not throw on a row with neither, though the database forbids one', () => {
    const party = sowParty({});
    expect(party.name).toBe('Unknown');
    expect(party.href).toBeNull();
  });
});

describe('creating a proposal', () => {
  const base = {
    title: 'Website for Lab Management',
    scope: 'Build the thing described here.',
    value: '85000',
  };

  it('takes a lead', () => {
    expect(sowSchema.safeParse({ ...base, leadId: 'l1' }).success).toBe(true);
  });

  it('takes a client, for repeat work with someone who already signed', () => {
    expect(sowSchema.safeParse({ ...base, clientId: 'c1' }).success).toBe(true);
  });

  it('refuses a proposal addressed to nobody', () => {
    expect(sowSchema.safeParse(base).success).toBe(false);
  });

  it('refuses a proposal addressed to both', () => {
    expect(sowSchema.safeParse({ ...base, leadId: 'l1', clientId: 'c1' }).success).toBe(false);
  });
});
