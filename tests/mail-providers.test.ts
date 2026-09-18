import { describe, it, expect } from 'vitest';
import { resolveTarget } from '../scripts/mail-providers';

const ok = (answer: string) => {
  const t = resolveTarget(answer);
  if ('error' in t) throw new Error(`expected a target, got: ${t.error}`);
  return t;
};
const err = (answer: string) => {
  const t = resolveTarget(answer);
  if (!('error' in t)) throw new Error(`expected an error, got host ${t.host}`);
  return t.error;
};

describe('working out which mail server to talk to', () => {
  it('takes a provider by name', () => {
    expect(ok('gmail').host).toBe('smtp.gmail.com');
    expect(ok('resend').host).toBe('smtp.resend.com');
    expect(ok('brevo').port).toBe(587);
  });

  /**
   * The question asks for a provider and people answer with their address,
   * which is reasonable. It was first accepted as a hostname — it contains a
   * dot — and DNS was asked to resolve `someone@gmail.com`.
   */
  it('takes an email address and works out the provider from its domain', () => {
    const t = ok('rajg17639@gmail.com');
    expect(t.host).toBe('smtp.gmail.com');
    expect(t.defaultUser).toBe('rajg17639@gmail.com');
  });

  it('keeps the address as typed, since the username is case-sensitive', () => {
    expect(ok('Raj.Gupta@Gmail.com').defaultUser).toBe('Raj.Gupta@Gmail.com');
  });

  it('knows the usual aliases for the same provider', () => {
    for (const address of ['a@googlemail.com', 'a@hotmail.com', 'a@live.com', 'a@outlook.com']) {
      expect(resolveTarget(address), address).not.toHaveProperty('error');
    }
  });

  it('takes a hostname directly, for a company mail server', () => {
    const t = ok('smtp.zootechx.com');
    expect(t.host).toBe('smtp.zootechx.com');
    expect(t.port).toBe(587);
    expect(t.defaultUser).toBe('');
  });

  it('never returns an address as a hostname', () => {
    expect(err('someone@a-company-we-do-not-know.com')).toContain('not a mailbox provider');
  });

  it('says what to do about an address on your own domain', () => {
    expect(err('billing@zootechx.com')).toContain('SMTP hostname');
  });

  it('refuses things that are not hostnames at all', () => {
    expect(err('gmial')).toContain('not a hostname');
    expect(err('smtp gmail com')).toContain('not a hostname');
    expect(err('   ')).toContain('Nothing entered');
  });

  it('ignores surrounding whitespace from a paste', () => {
    expect(ok('  gmail  ').host).toBe('smtp.gmail.com');
    expect(ok(' raj@gmail.com ').defaultUser).toBe('raj@gmail.com');
  });
});
