import NextAuth, { CredentialsSignin } from 'next-auth';
import { passwordVersion } from './password-version';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from './db';
import { authConfig } from './auth.config';
import { audit } from './audit';
import { clearFailures, lockoutRemainingMs, recordFailure } from './auth-throttle';

// Auth.js redacts anything else authorize() throws, so a lockout, a suspended
// account and a database outage would all reach the form looking the same.
// These carry a code the form can tell apart.
class LockedOut extends CredentialsSignin { code = 'locked'; }
class Suspended extends CredentialsSignin { code = 'suspended'; }

const credentialsSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const { email, password } = parsed.data;

        const locked = lockoutRemainingMs(email);
        if (locked > 0) {
          throw new LockedOut();
        }

        const user = await prisma.user.findUnique({
          where: { email: email.toLowerCase().trim() },
        });

        // Always run a hash comparison so a missing user and a wrong password
        // take the same time — otherwise the response time enumerates accounts.
        const hash = user?.passwordHash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv';
        const ok = await bcrypt.compare(password, hash);

        if (!user || !ok || user.deletedAt) {
          recordFailure(email);
          return null;
        }
        // Sub Admin and Client are retired roles; such accounts cannot sign in.
        if (user.status === 'SUSPENDED' || user.role === 'SUB_ADMIN' || user.role === 'CLIENT') {
          throw new Suspended();
        }

        clearFailures(email);

        await prisma.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });

        await audit({
          actorId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: 'auth.login',
          entity: 'user',
          entityId: user.id,
          summary: `${user.name} signed in`,
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          clientId: user.clientId,
          image: user.avatarUrl,
          pwv: passwordVersion(user.passwordHash),
        };
      },
    }),
  ],
});

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
