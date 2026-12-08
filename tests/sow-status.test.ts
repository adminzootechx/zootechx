import { describe, expect, it } from 'vitest';
import { sowStatusKey } from '@/lib/sow/status';

describe('proposal status label', () => {
  it('shows the admin review while a proposal is a draft', () => {
    expect(sowStatusKey('DRAFT', 'PENDING')).toBe('TO_REVIEW');
    expect(sowStatusKey('DRAFT', 'ACCEPTED')).toBe('READY_TO_SEND');
    expect(sowStatusKey('DRAFT', 'REJECTED')).toBe('REJECTED');
  });

  it('reads Ready to send when the admin wrote it, so there was no review', () => {
    expect(sowStatusKey('DRAFT', null)).toBe('READY_TO_SEND');
    expect(sowStatusKey('DRAFT', undefined)).toBe('READY_TO_SEND');
  });

  it('shows the sending stage once it has gone to the client', () => {
    for (const s of ['SENT', 'VIEWED', 'SIGNED', 'EXPIRED', 'REVOKED']) {
      expect(sowStatusKey(s, 'ACCEPTED')).toBe(s);
    }
  });
});
