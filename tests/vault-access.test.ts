import { describe, expect, it } from 'vitest';
import { canRevealCredential } from '@/lib/rbac';

describe('who can see a vault secret', () => {
  it('lets the Super Admin see any secret, and the retired Sub Admin none', () => {
    expect(canRevealCredential({ role: 'SUPER_ADMIN' }, 'a')).toBe(true);
    expect(canRevealCredential({ role: 'SUB_ADMIN' }, 'a')).toBe(false);
  });

  it('gives a developer nothing without a grant', () => {
    expect(canRevealCredential({ role: 'DEVELOPER' }, 'a')).toBe(false);
  });

  it('opens only the secret that was granted', () => {
    const developer = { role: 'DEVELOPER' as const, grants: ['credential:reveal:a'] };
    expect(canRevealCredential(developer, 'a')).toBe(true);
    expect(canRevealCredential(developer, 'b')).toBe(false);
  });

  it('opens the vault to every staff role, one granted secret at a time', () => {
    for (const role of ['SALES', 'DEVELOPER', 'MARKETING', 'ACCOUNTS'] as const) {
      expect(canRevealCredential({ role }, 'a'), role).toBe(false);
      expect(canRevealCredential({ role, grants: ['credential:reveal:a'] }, 'a'), role).toBe(true);
    }
  });

  it('ignores a grant held by a retired client login', () => {
    expect(canRevealCredential({ role: 'CLIENT', grants: ['credential:reveal:a'] }, 'a')).toBe(false);
  });

  it('closes the vault when the admin panel switches it off for the role', () => {
    const dev = { role: 'DEVELOPER' as const, grants: ['credential:reveal:a'], disabled: ['credential'] };
    expect(canRevealCredential(dev, 'a')).toBe(false);
  });
});
