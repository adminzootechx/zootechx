import { describe, it, expect } from 'vitest';
import { inspectEnv } from '@/lib/env';

/**
 * The app is deliberately forgiving in development — every provider falls back
 * to a mock and every secret loads lazily, so a fresh checkout runs with no
 * accounts at all. These check that the same forgiveness cannot follow it into
 * production, where a missing key means silent data loss rather than a nudge.
 */
const good = {
  AUTH_SECRET: 'a'.repeat(44),
  VAULT_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  DATABASE_URL: 'postgresql://user:pass@db.internal.example.com:5432/xcc?sslmode=require',
  DIRECT_URL: 'postgresql://user:pass@db.internal.example.com:5432/xcc?sslmode=require',
  NEXT_PUBLIC_APP_URL: 'https://crm.zootechx.com',
  CRON_SECRET: 'cron-secret',
  STORAGE_PROVIDER: 's3',
  // Naming the provider is not configuring it: getStorageProvider() falls back
  // to local disk without a key, which on a serverless host fails with EROFS
  // the first time an invoice is sent.
  S3_ACCESS_KEY_ID: 'AKIAEXAMPLEONLY',
  PAYMENTS_PROVIDER: 'razorpay',
  EMAIL_PROVIDER: 'sendgrid',
  // Same point as S3_ACCESS_KEY_ID above: getEmailProvider() returns the mock
  // without these, so the deployment reads as configured while every send is
  // recorded against a provider that was never reachable.
  SENDGRID_API_KEY: 'EXAMPLE-ONLY-not-a-real-key',
  EMAIL_FROM: 'billing@crm.zootechx.com',
  WHATSAPP_PROVIDER: 'meta',
  WHATSAPP_ACCESS_TOKEN: 'EXAMPLE-ONLY-not-a-real-token',
  WHATSAPP_PHONE_NUMBER_ID: '000000000000000',
};

const errorsFor = (overrides: Record<string, string | undefined>) =>
  inspectEnv({ ...good, ...overrides }).errors;

describe('environment check', () => {
  it('passes a fully configured deployment', () => {
    const { errors, warnings } = inspectEnv(good);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('refuses a session secret short enough to guess', () => {
    expect(errorsFor({ AUTH_SECRET: 'hunter2' })).toHaveLength(1);
    expect(errorsFor({ AUTH_SECRET: undefined })).toHaveLength(1);
  });

  it('refuses a vault key that is not exactly 32 bytes', () => {
    expect(errorsFor({ VAULT_MASTER_KEY: undefined })).toHaveLength(1);
    expect(errorsFor({ VAULT_MASTER_KEY: 'not-base64!!' })).toHaveLength(1);
    expect(errorsFor({ VAULT_MASTER_KEY: Buffer.alloc(16).toString('base64') })).toHaveLength(1);
    expect(errorsFor({ VAULT_MASTER_KEY: Buffer.alloc(32).toString('base64') })).toHaveLength(0);
  });

  it('refuses a deployment still pointed at a development database', () => {
    for (const host of ['localhost', '127.0.0.1', '0.0.0.0']) {
      const errors = errorsFor({ DATABASE_URL: `postgresql://p:p@${host}:5432/postgres` });
      expect(errors, host).toHaveLength(1);
      expect(errors[0]).toContain('not a production database');
    }
  });

  it('refuses to send clients links it cannot make https', () => {
    expect(errorsFor({ NEXT_PUBLIC_APP_URL: 'http://crm.zootechx.com' })).toHaveLength(1);
    expect(errorsFor({ NEXT_PUBLIC_APP_URL: undefined })).toHaveLength(1);
  });

  it('collects every problem at once rather than stopping at the first', () => {
    expect(
      errorsFor({ AUTH_SECRET: '', VAULT_MASTER_KEY: '', NEXT_PUBLIC_APP_URL: '' })
    ).toHaveLength(3);
  });

  it('warns rather than blocks when a provider is still a mock', () => {
    const { errors, warnings } = inspectEnv({ ...good, EMAIL_PROVIDER: 'mock' });
    expect(errors).toEqual([]);
    expect(warnings.join(' ')).toContain('nothing reaches a client');
  });

  it('warns that scheduled work is silently off without a cron secret', () => {
    const { warnings } = inspectEnv({ ...good, CRON_SECRET: undefined });
    expect(warnings.join(' ')).toContain('will never run');
  });

  it('warns that local storage cannot be written on a container host', () => {
    const { warnings } = inspectEnv({ ...good, STORAGE_PROVIDER: 'local' });
    expect(warnings.join(' ')).toContain('EROFS');
  });

  /**
   * Naming a provider without its credentials is worse than naming none:
   * getStorageProvider() falls back to local disk, so the deployment looks
   * configured and then fails at the moment an invoice is sent. Observed in
   * production as `EROFS: read-only file system, open '/var/task/storage/...'`.
   */
  describe('a storage provider that is named but not configured', () => {
    it('blocks blob with no token', () => {
      const errors = errorsFor({ STORAGE_PROVIDER: 'blob', BLOB_READ_WRITE_TOKEN: undefined });
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('BLOB_READ_WRITE_TOKEN');
    });

    it('accepts blob once the store is linked', () => {
      expect(
        errorsFor({ STORAGE_PROVIDER: 'blob', BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_EXAMPLEONLY' })
      ).toEqual([]);
    });

    it('blocks s3 with no key, under either name', () => {
      for (const name of ['s3', 'r2']) {
        const errors = errorsFor({ STORAGE_PROVIDER: name, S3_ACCESS_KEY_ID: undefined });
        expect(errors, name).toHaveLength(1);
        expect(errors[0]).toContain('S3_ACCESS_KEY_ID');
      }
    });

    it('does not warn about local disk when blob is configured', () => {
      const { warnings } = inspectEnv({
        ...good,
        STORAGE_PROVIDER: 'blob',
        BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_EXAMPLEONLY',
      });
      expect(warnings.join(' ')).not.toContain('EROFS');
    });
  });

  /**
   * Neon serves the same database on two hostnames. Pointing migrations at the
   * pooled one fails with prepared-statement errors that read like a broken
   * migration, so it is worth naming before anyone spends an evening on it.
   */
  describe('pooled and direct endpoints', () => {
    const neon = {
      ...good,
      DATABASE_URL: 'postgresql://u:p@ep-cool-bird-123-pooler.ap-south-1.aws.neon.tech/xcc?sslmode=require',
      DIRECT_URL: 'postgresql://u:p@ep-cool-bird-123.ap-south-1.aws.neon.tech/xcc?sslmode=require',
    };

    it('is quiet when they are set the right way round', () => {
      expect(inspectEnv(neon)).toEqual({ errors: [], warnings: [] });
    });

    it('catches migrations aimed at the pooled endpoint', () => {
      const { warnings } = inspectEnv({ ...neon, DIRECT_URL: neon.DATABASE_URL });
      expect(warnings.join(' ')).toContain('Migrations need the direct one');
    });

    it('catches an unencrypted connection to a remote database', () => {
      const { warnings } = inspectEnv({
        ...neon,
        DATABASE_URL: neon.DATABASE_URL.replace('?sslmode=require', ''),
      });
      expect(warnings.join(' ')).toContain('should be encrypted');
    });

    it('says nothing about ssl or pooling for a local database', () => {
      const { warnings } = inspectEnv({
        ...good,
        DATABASE_URL: 'postgresql://p:p@localhost:5432/postgres',
        DIRECT_URL: 'postgresql://p:p@localhost:5432/postgres',
      });
      expect(warnings.join(' ')).not.toContain('encrypted');
      expect(warnings.join(' ')).not.toContain('pooled');
    });
  });
});
