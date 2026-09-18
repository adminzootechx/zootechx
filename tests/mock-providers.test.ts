import { describe, it, expect, afterEach } from 'vitest';
import { getEmailProvider } from '@/lib/integrations/email';
import { getWhatsAppProvider } from '@/lib/integrations/whatsapp';

/**
 * A proposal reported as sent, that no client ever received, is the worst
 * outcome this app has: the delivery failed and the one person who could
 * have noticed was told it succeeded. These pin the rule that the mock is a
 * development convenience and never a production one.
 */
const original = process.env.NODE_ENV;
const setEnv = (value: string) => {
  (process.env as Record<string, string | undefined>).NODE_ENV = value;
};
afterEach(() => setEnv(original ?? 'test'));

const message = {
  to: 'client@example.com',
  subject: 'Proposal XCC/26-27/0002',
  html: '<p>Attached.</p>',
};

describe('the mock email provider', () => {
  it('succeeds in development, so a fresh checkout can watch the whole flow', async () => {
    setEnv('development');
    const result = await getEmailProvider().send(message);
    expect(result.accepted).toBe(true);
    expect(result.provider).toBe('mock');
  });

  it('refuses in production rather than reporting a delivery that did not happen', async () => {
    setEnv('production');
    const result = await getEmailProvider().send(message);
    expect(result.accepted).toBe(false);
    expect(result.provider).toBe('mock');
  });

  it('says what to do about it, not just that it failed', async () => {
    setEnv('production');
    const { error } = await getEmailProvider().send(message);
    expect(error).toContain('EMAIL_PROVIDER');
    expect(error).toContain('nothing was delivered');
  });

  /**
   * Retrying a missing API key six times over an hour only delays the moment
   * someone finds out, so this must dead-letter on the first attempt.
   */
  it('fails permanently, so the queue does not back off against a missing key', async () => {
    setEnv('production');
    expect((await getEmailProvider().send(message)).permanent).toBe(true);
  });

  it('hands back no message id to record, because nothing was accepted', async () => {
    setEnv('production');
    expect((await getEmailProvider().send(message)).providerMessageId).toBe('');
  });
});

describe('the mock WhatsApp provider', () => {
  const template = { to: '+919000000000', templateName: 'invoice', bodyParams: [] };

  it('succeeds in development', async () => {
    setEnv('development');
    expect((await getWhatsAppProvider().sendTemplate(template)).accepted).toBe(true);
  });

  it('refuses permanently in production', async () => {
    setEnv('production');
    const result = await getWhatsAppProvider().sendTemplate(template);
    expect(result.accepted).toBe(false);
    expect(result.permanent).toBe(true);
    expect(result.error).toContain('WHATSAPP_PROVIDER');
  });
});
