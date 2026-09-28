import { afterEach, describe, expect, it, vi } from 'vitest';

// If the production guard ever went missing, the handler would be reached —
// and an unsigned POST could mark any invoice paid. Fail loudly if it is.
const handlePaymentWebhook = vi.fn(async () => ({ status: 200, body: { received: true } }));
vi.mock('@/lib/webhooks/handle-payment', () => ({ handlePaymentWebhook }));

const { POST } = await import('../src/app/api/webhooks/mock/route');

const forgedPayment = () =>
  new Request('https://example.com/api/webhooks/mock', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      id: 'evt_forged', event: 'payment.captured',
      payment: { id: 'pay_forged', amount: 100000, currency: 'INR', notes: { invoiceId: 'any-invoice' } },
    }),
  });

describe('the demo payment webhook', () => {
  afterEach(() => { vi.unstubAllEnvs(); handlePaymentWebhook.mockClear(); });

  it('refuses an unsigned payment in production without touching anything', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(forgedPayment() as any);
    expect(res.status).toBe(404);
    expect(handlePaymentWebhook).not.toHaveBeenCalled();
  });

  it('refuses in production even when PAYMENTS_PROVIDER says mock', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PAYMENTS_PROVIDER', 'mock');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(forgedPayment() as any);
    expect(res.status).toBe(404);
    expect(handlePaymentWebhook).not.toHaveBeenCalled();
  });

  it('hands the demo checkout to the mock provider in development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(forgedPayment() as any);
    expect(res.status).toBe(200);
    expect(handlePaymentWebhook).toHaveBeenCalledWith('mock', expect.any(String), expect.any(Object));
  });
});
