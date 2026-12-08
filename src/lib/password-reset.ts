import { createHmac, timingSafeEqual } from 'crypto';
import { passwordVersion } from './password-version';

/**
 * Signed, single-use reset links. The token carries the user id, an expiry and
 * a fingerprint of the current password hash, signed with AUTH_SECRET. Setting
 * a new password changes the fingerprint, so the link stops working once used.
 * No table is needed.
 */
export const RESET_VALID_MS = 60 * 60_000;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error('AUTH_SECRET is not set');
  return s;
}

function sign(payload: string) {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function createResetToken(userId: string, passwordHash: string | null, now = Date.now()) {
  const payload = `${userId}.${now + RESET_VALID_MS}.${passwordVersion(passwordHash)}`;
  return Buffer.from(`${payload}.${sign(payload)}`).toString('base64url');
}

export function readResetToken(token: string) {
  try {
    const parts = Buffer.from(token, 'base64url').toString().split('.');
    if (parts.length !== 4) return null;
    const [userId, expires, pwv, sig] = parts;
    return { userId, expires: Number(expires), pwv, sig };
  } catch {
    return null;
  }
}

export function isResetTokenValid(token: string, passwordHash: string | null, now = Date.now()) {
  const t = readResetToken(token);
  if (!t || !Number.isFinite(t.expires) || t.expires < now) return false;
  if (t.pwv !== passwordVersion(passwordHash)) return false;
  const expected = Buffer.from(sign(`${t.userId}.${t.expires}.${t.pwv}`));
  const given = Buffer.from(t.sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
