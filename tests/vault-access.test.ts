import { describe, expect, it } from 'vitest';
import { canRevealCredential } from '@/lib/rbac';

describe('who can see a vault secret', () => {
  it('lets both admins see any secret', () => {
    expect(canRevealCredential({ role: 'SUPER_ADMIN' }, 'a')).toBe(true);
    expect(canRevealCredential({ role: 'SUB_ADMIN' }, 'a')).toBe(true);
  });

  it('gives a developer nothing without a grant', () => {
    expect(canRevealCredential({ role: 'DEVELOPER' }, 'a')).toBe(false);
  });

  it('opens only the secret that was granted', () => {
    const developer = { role: 'DEVELOPER' as const, grants: ['credential:reveal:a'] };
    expect(canRevealCredential(developer, 'a')).toBe(true);
    expect(canRevealCredential(developer, 'b')).toBe(false);
  });

  it('ignores a grant held by a role that cannot open the vault', () => {
    for (const role of ['SALES', 'CLIENT'] as const) {
      expect(canRevealCredential({ role, grants: ['credential:reveal:a'] }, 'a')).toBe(false);
    }
  });
});
