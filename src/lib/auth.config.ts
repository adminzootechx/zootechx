import type { NextAuthConfig } from 'next-auth';

const HOUR = 60 * 60 * 1000;

/** How long a sign-in lasts without use, unless "Stay signed in" was ticked. */
export const IDLE_LIMIT_MS = 8 * HOUR;
/**
 * When it was ticked, the sign-in is meant to last for good. Browsers keep no
 * cookie longer than 400 days, and every visit starts those 400 days again.
 */
export const REMEMBER_DAYS = 400;

/**
 * Edge-safe half of the auth config.
 *
 * Middleware runs on the edge runtime, where bcrypt and Prisma cannot run.
 * So the provider list (which needs both) lives in auth.ts, and only the
 * callbacks and page config live here, where middleware can import them.
 */
export const authConfig = {
  pages: {
    signIn: '/login',
    error: '/login',
  },
  session: {
    strategy: 'jwt',
    // Auth.js has one lifetime for everybody, so this is the longer one. The
    // jwt callback below ends the ordinary sign-ins sooner.
    maxAge: REMEMBER_DAYS * 24 * 60 * 60,
    updateAge: 60 * 30,
  },
  trustHost: true,
  providers: [], // populated in auth.ts
  callbacks: {
    jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id as string;
        token.role = (user as { role?: string }).role;
        token.clientId = (user as { clientId?: string | null }).clientId ?? null;
        token.name = user.name;
        token.email = user.email;
        token.pwv = (user as { pwv?: string }).pwv;
        token.remember = (user as { remember?: boolean }).remember === true;
      } else if (!token.remember) {
        // Sign-ins from before this check carry no seenAt; they start now.
        const seenAt = typeof token.seenAt === 'number' ? token.seenAt : Date.now();
        if (Date.now() - seenAt > IDLE_LIMIT_MS) return null;
      }
      token.seenAt = Date.now();
      // `update()` from the client refreshes sudo state without a re-login.
      if (trigger === 'update' && session?.sudoUntil) {
        token.sudoUntil = session.sudoUntil;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as never;
        session.user.clientId = (token.clientId as string | null) ?? null;
        session.user.pwv = token.pwv as string | undefined;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
