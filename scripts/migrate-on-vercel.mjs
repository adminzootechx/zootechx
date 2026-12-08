// Runs during the Vercel build. On a production deploy it applies any pending
// Prisma migrations to the live database before the app is built, so new code
// never goes live against an old database. Preview deploys skip it, so they
// can never change the live data. If a migration fails, the build fails and
// Vercel keeps the previous deployment live.
import { execSync } from 'node:child_process';

if (process.env.VERCEL_ENV === 'production') {
  console.log('Production deploy: applying database migrations…');
  execSync('npx prisma migrate deploy', { stdio: 'inherit' });
} else {
  console.log(`Skipping migrations (VERCEL_ENV=${process.env.VERCEL_ENV ?? 'unset'}).`);
}
