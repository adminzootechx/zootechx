import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REMEMBER_DAYS, authConfig } from '@/lib/auth.config';

/** "Stay signed in": who is signed out after 8 idle hours, and who is not. */

const HOUR = 60 * 60 * 1000;
type Token = Record<string, unknown> | null;
const jwt = (args: Record<string, unknown>) => authConfig.callbacks.jwt(args as never) as Token;

const signIn = (remember?: boolean) =>
  jwt({ token: {}, user: { id: 'u1', role: 'SALES', name: 'A', email: 'a@xcc.test', remember } });
const visit = (token: Token) => jwt({ token: { ...token } });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-14T09:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

describe('stay signed in', () => {
  it('ends an ordinary sign-in after 8 idle hours', () => {
    const token = signIn(false);
    vi.advanceTimersByTime(9 * HOUR);
    expect(visit(token)).toBeNull();
  });

  it('treats a missing choice as an ordinary sign-in', () => {
    const token = signIn();
    vi.advanceTimersByTime(9 * HOUR);
    expect(visit(token)).toBeNull();
  });

  it('keeps an ordinary sign-in going while it is in use', () => {
    let token = signIn(false);
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(7 * HOUR);
      token = visit(token);
      expect(token).not.toBeNull();
    }
  });

  it('keeps a remembered sign-in after a year away', () => {
    const token = signIn(true);
    vi.advanceTimersByTime(365 * 24 * HOUR);
    expect(visit(token)).toMatchObject({ id: 'u1', remember: true });
  });

  it('keeps the cookie as long as browsers allow', () => {
    expect(REMEMBER_DAYS).toBe(400);
    expect(authConfig.session.maxAge).toBe(400 * 24 * 60 * 60);
  });

  it('does not sign out people who signed in before this existed', () => {
    const old = visit({ id: 'u1', role: 'SALES', pwv: 'x' });
    expect(old).toMatchObject({ id: 'u1' });
    vi.advanceTimersByTime(9 * HOUR);
    expect(visit(old)).toBeNull();
  });
});
