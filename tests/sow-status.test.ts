import { describe, expect, it } from 'vitest';
import { sowStatusKey } from '@/lib/sow/status';

describe('proposal status label', () => {
  it('shows the admin review while a proposal is a draft', () => {
    expect(sowStatusKey('DRAFT', 'PENDING')).toBe('TO_REVIEW');
    expect(sowStatusKey('DRAFT', 'ACCEPTED')).toBe('ACCEPTED');
    expect(sowStatusKey('DRAFT', 'REJECTED')).toBe('REJECTED');
  });

  it('stays Draft when the admin wrote it, so there was no review', () => {
    expect(sowStatusKey('DRAFT', null)).toBe('DRAFT');
    expect(sowStatusKey('DRAFT', undefined)).toBe('DRAFT');
  });

  it('shows the sending stage once it has gone to the client', () => {
    for (const s of ['SENT', 'VIEWED', 'SIGNED', 'EXPIRED', 'REVOKED']) {
      expect(sowStatusKey(s, 'ACCEPTED')).toBe(s);
    }
  });
});
