import { describe, expect, it } from 'vitest';
import { hmacSha256 } from '../src/lib/crypto';
import { plainText, verifyWebsiteSignature, websiteLeadSchema } from '../src/lib/webhooks/website-lead';

const secret = 'test-secret-value';
const body = JSON.stringify({ id: 'lead_12345678', name: 'Asha', email: 'asha@example.com' });
const now = 1_800_000_000_000;
const ts = String(now / 1000);
const sign = (t: string, b: string, s = secret) => hmacSha256(`${t}.${b}`, s);

describe('website lead signature', () => {
  it('accepts a fresh, correctly signed delivery', () => {
    expect(verifyWebsiteSignature(body, { timestamp: ts, signature: sign(ts, body) }, secret, now)).toEqual({ valid: true });
  });

  it('refuses a body changed after signing', () => {
    const r = verifyWebsiteSignature(body.replace('Asha', 'Mallory'), { timestamp: ts, signature: sign(ts, body) }, secret, now);
    expect(r.valid).toBe(false);
  });

  it('refuses a signature made with another secret', () => {
    expect(verifyWebsiteSignature(body, { timestamp: ts, signature: sign(ts, body, 'wrong') }, secret, now).valid).toBe(false);
  });

  it('refuses a replay older than five minutes', () => {
    const old = String(now / 1000 - 301);
    expect(verifyWebsiteSignature(body, { timestamp: old, signature: sign(old, body) }, secret, now)).toEqual({ valid: false, reason: 'Stale request' });
  });

  it('refuses a missing signature or timestamp', () => {
    expect(verifyWebsiteSignature(body, { timestamp: ts }, secret, now).valid).toBe(false);
    expect(verifyWebsiteSignature(body, { signature: sign(ts, body) }, secret, now).valid).toBe(false);
  });
});

describe('website lead payload', () => {
  it('needs a name and a valid email', () => {
    expect(websiteLeadSchema.safeParse({ id: 'lead_12345678', name: '', email: 'a@b.co' }).success).toBe(false);
    expect(websiteLeadSchema.safeParse({ id: 'lead_12345678', name: 'A', email: 'nope' }).success).toBe(false);
    expect(websiteLeadSchema.safeParse({ id: 'lead_12345678', name: 'A', email: 'a@b.co', phone: '' }).success).toBe(true);
  });

  it('accepts a phone number instead of an email, but not neither', () => {
    expect(websiteLeadSchema.safeParse({ id: 'lead_12345678', name: 'A', email: '', phone: '+91 98765 43210' }).success).toBe(true);
    expect(websiteLeadSchema.safeParse({ id: 'lead_12345678', name: 'A', email: '', phone: '' }).success).toBe(false);
    expect(websiteLeadSchema.safeParse({ id: 'lead_12345678', name: 'A' }).success).toBe(false);
  });

  it('keeps the services the visitor picked', () => {
    const r = websiteLeadSchema.safeParse({ id: 'lead_12345678', name: 'A', phone: '9876543210', services: ['Websites & eCommerce'] });
    expect(r.success && r.data.services).toEqual(['Websites & eCommerce']);
  });
});

describe('chat text in CRM notes', () => {
  it('drops markdown so notes read as plain text', () => {
    expect(plainText('- **Email:** [a@b.co](mailto:a@b.co)')).toBe('Email: a@b.co');
    expect(plainText('See the [contact page](/contact).')).toBe('See the contact page.');
  });
});
