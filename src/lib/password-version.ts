import { createHash } from 'node:crypto';

/**
 * A short fingerprint of the stored password hash, carried in the session.
 *
 * When the password changes, so does the hash, so every session issued before
 * the change stops matching and is turned away — without a database column or
 * a session table. Not secret-bearing: it is a digest of a bcrypt digest.
 */
export function passwordVersion(passwordHash: string | null | undefined): string {
  return createHash('sha256').update(passwordHash ?? '').digest('hex').slice(0, 16);
}
