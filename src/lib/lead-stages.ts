import type { LeadStatus } from '@prisma/client';

/**
 * The stages a lead can be moved through. The database also holds WON, which
 * marks a lead that became a client; it is set by converting, not chosen.
 * Qualified, Proposal sent, Lost and Dormant were retired and their leads moved.
 */
export const LEAD_STAGES = ['NEW', 'CONTACTED', 'NEGOTIATION'] as const satisfies readonly LeadStatus[];
export type LeadStage = (typeof LEAD_STAGES)[number];

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  NEGOTIATION: 'Negotiation',
};

/** Statuses of leads still being worked: everything but converted. */
export const OPEN_LEAD_STATUSES: LeadStatus[] = [...LEAD_STAGES];
