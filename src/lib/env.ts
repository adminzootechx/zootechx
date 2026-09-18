/**
 * Startup environment check.
 *
 * Every integration falls back to a mock and every secret has a lazy loader,
 * which is right for development — the app runs on a fresh checkout with no
 * accounts. In production the same forgiveness is a hazard: a deployment with
 * no VAULT_MASTER_KEY boots happily and only fails when someone opens the
 * vault, and a deployment still pointed at a laptop's database boots too.
 *
 * So production is checked once at startup and refuses to come up with a list
 * of everything that is wrong, rather than one failure at a time in the middle
 * of somebody's work. Development only ever prints notes.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function decodesTo32Bytes(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return Buffer.from(value, 'base64').length === 32;
  } catch {
    return false;
  }
}

export interface EnvReport {
  errors: string[];
  warnings: string[];
}

export function inspectEnv(env: Record<string, string | undefined> = process.env): EnvReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  // --- Secrets that make the app unsafe or unusable when missing ---

  if (!env.AUTH_SECRET || env.AUTH_SECRET.trim().length < 32) {
    errors.push(
      'AUTH_SECRET is missing or shorter than 32 characters. It signs session ' +
        'tokens and the signed file links clients open without an account. ' +
        'Generate one with: openssl rand -base64 32'
    );
  }

  if (!decodesTo32Bytes(env.VAULT_MASTER_KEY)) {
    errors.push(
      'VAULT_MASTER_KEY is missing or does not decode to 32 bytes. The ' +
        'credentials vault cannot read or write without it. Generate one with: ' +
        'openssl rand -base64 32 — and keep it in a secrets manager, because ' +
        'losing it makes every stored secret permanently unreadable.'
    );
  }

  // --- Where the data lives ---

  const dbHost = hostOf(env.DATABASE_URL);
  if (!env.DATABASE_URL) {
    errors.push('DATABASE_URL is not set.');
  } else if (dbHost && LOCAL_HOSTS.has(dbHost)) {
    errors.push(
      `DATABASE_URL points at ${dbHost}. The bundled development database ` +
        '(npm run db:local) is not a production database — it has no backups, ' +
        'no durability guarantees and disappears with the machine.'
    );
  }

  // --- The pooled/direct split, which fails late and confusingly ---

  const directHost = hostOf(env.DIRECT_URL);
  if (dbHost && !LOCAL_HOSTS.has(dbHost)) {
    if (!env.DATABASE_URL?.includes('sslmode=require')) {
      warnings.push(
        `DATABASE_URL has no sslmode=require. Traffic to ${dbHost} should be encrypted — ` +
          'Neon and most managed providers put it on the string for you.'
      );
    }
    if (dbHost.includes('-pooler') && directHost?.includes('-pooler')) {
      warnings.push(
        'DATABASE_URL and DIRECT_URL both point at the pooled endpoint. Migrations ' +
          'need the direct one: the same host with `-pooler` removed. Left as is, ' +
          '`prisma migrate deploy` fails with prepared-statement errors that read ' +
          'like a broken migration.'
      );
    }
  }

  // --- How the app addresses itself ---

  const appUrl = env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) {
    errors.push(
      'NEXT_PUBLIC_APP_URL is not set. Invoice links, signing links and PDF ' +
        'footers are built from it, so they would go out pointing nowhere.'
    );
  } else if (!appUrl.startsWith('https://')) {
    errors.push(
      `NEXT_PUBLIC_APP_URL is "${appUrl}". Client signing links and invoice ` +
        'payment pages must be https in production.'
    );
  }

  // --- Things that work, but not the way anyone expects ---

  if (!env.CRON_SECRET) {
    warnings.push(
      'CRON_SECRET is not set, so /api/cron/* answers 401 to everything. ' +
        'Overdue flags, dunning reminders, follow-up nudges and recurring ' +
        'retainer invoices will never run.'
    );
  }

  const storage = (env.STORAGE_PROVIDER ?? 'local').toLowerCase();
  if (storage === 'local') {
    warnings.push(
      'STORAGE_PROVIDER is local. Invoice and contract PDFs are written to the ' +
        'filesystem — fine on a server with a persistent disk, but on a ' +
        'container host the write fails outright with EROFS. Set blob, s3 or r2.'
    );
  }

  // Both of these fall back to the local provider, which on a serverless host
  // means sending an invoice fails with EROFS at the moment it is sent. Say so
  // at startup rather than letting it surface as a dispatch error later.
  if ((storage === 'blob' || storage === 'vercel-blob') && !env.BLOB_READ_WRITE_TOKEN) {
    warnings.push(
      'STORAGE_PROVIDER is blob but BLOB_READ_WRITE_TOKEN is not set, so writes ' +
        'fall back to local disk and fail with EROFS. Link a Blob store: ' +
        'vercel blob create-store <name> --access private'
    );
  }
  if ((storage === 's3' || storage === 'r2') && !env.S3_ACCESS_KEY_ID) {
    warnings.push(
      `STORAGE_PROVIDER is ${storage} but S3_ACCESS_KEY_ID is not set, so writes ` +
        'fall back to local disk and fail with EROFS.'
    );
  }

  const mocked: Array<[string, string]> = [
    [
      'PAYMENTS_PROVIDER',
      'PAYMENTS_PROVIDER is mock. Payment links are generated but no money can ' +
        'be collected, and every invoice can be marked paid from a fake page.',
    ],
    [
      'EMAIL_PROVIDER',
      'EMAIL_PROVIDER is mock. In production the mock refuses rather than ' +
        'pretending, so invoices and proposals will fail to send with a reason ' +
        'attached — nothing reaches a client until this is set to sendgrid or smtp.',
    ],
    [
      'WHATSAPP_PROVIDER',
      'WHATSAPP_PROVIDER is mock, so WhatsApp sends fail the same way. Note the ' +
        'real provider also needs Meta-approved templates, which take days to ' +
        'be reviewed.',
    ],
  ];

  for (const [variable, message] of mocked) {
    if ((env[variable] ?? 'mock').toLowerCase() === 'mock') warnings.push(message);
  }

  /**
   * A provider named without its credentials is the trap: getEmailProvider()
   * hands back the mock, so the deployment reads as configured and every send
   * is recorded against a provider that was never reachable.
   *
   * These warn rather than block. An errors entry here refuses the whole
   * deployment, which is right for a missing AUTH_SECRET and disproportionate
   * for a misconfigured mailer — it would take a working CRM offline over a
   * feature nobody is using yet. The send path is where this has to be caught,
   * and it is: the mocks refuse in production and say which variable to set.
   */
  const email = (env.EMAIL_PROVIDER ?? 'mock').toLowerCase();
  if (email === 'sendgrid' && !env.SENDGRID_API_KEY) {
    warnings.push(
      'EMAIL_PROVIDER is sendgrid but SENDGRID_API_KEY is not set, so email ' +
        'falls back to the mock and nothing is delivered.'
    );
  }
  if (email === 'smtp' && !env.SMTP_HOST) {
    warnings.push(
      'EMAIL_PROVIDER is smtp but SMTP_HOST is not set, so email falls back to ' +
        'the mock and nothing is delivered.'
    );
  }
  if (email !== 'mock' && !env.EMAIL_FROM) {
    warnings.push(
      'EMAIL_FROM is not set, so outgoing mail has no sender address. It must ' +
        'also be an address the provider has verified, or everything is rejected.'
    );
  }

  const whatsapp = (env.WHATSAPP_PROVIDER ?? 'mock').toLowerCase();
  if (whatsapp === 'meta' && !(env.WHATSAPP_ACCESS_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID)) {
    warnings.push(
      'WHATSAPP_PROVIDER is meta but WHATSAPP_ACCESS_TOKEN or ' +
        'WHATSAPP_PHONE_NUMBER_ID is missing, so WhatsApp falls back to the mock.'
    );
  }

  return { errors, warnings };
}

/**
 * Called once from instrumentation.ts when the server starts.
 * Throws in production; in development it prints and carries on.
 */
export function assertEnv(): void {
  const { errors, warnings } = inspectEnv();
  const production = process.env.NODE_ENV === 'production';

  if (warnings.length) {
    const label = production ? '⚠  Production warnings' : 'ℹ  Development notes';
    console.warn(`\n${label}:\n${warnings.map((w) => `   • ${w}`).join('\n')}\n`);
  }

  if (!errors.length) return;

  if (!production) {
    console.warn(
      `ℹ  Not production-ready yet (fine for development):\n${errors
        .map((e) => `   • ${e}`)
        .join('\n')}\n`
    );
    return;
  }

  throw new Error(
    `Refusing to start. ${errors.length} environment problem` +
      `${errors.length === 1 ? '' : 's'}:\n\n` +
      errors.map((e, i) => `  ${i + 1}. ${e}`).join('\n\n') +
      '\n'
  );
}
