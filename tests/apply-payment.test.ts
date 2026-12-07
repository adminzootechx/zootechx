import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown> & { id: string; status: string; amount: unknown };
let rows: Row[] = [];
let invoice: Record<string, unknown>;

const tx = {
  invoice: {
    findUniqueOrThrow: async () => invoice,
    // No credit notes in these cases.
    findMany: async () => [],
    update: async ({ data }: { data: object }) => (invoice = { ...invoice, ...data }),
  },
  payment: {
    findUnique: async ({ where }: { where: { gatewayPaymentId: string } }) =>
      rows.find((r) => r.gatewayPaymentId === where.gatewayPaymentId) ?? null,
    findFirst: async () => rows.find((r) => r.status === 'PENDING') ?? null,
    findMany: async () => rows.filter((r) => r.status === 'SUCCESS'),
    create: async ({ data }: { data: object }) => {
      const row = { id: `p${rows.length + 1}`, ...data } as Row;
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: { where: { id: string }; data: object }) =>
      Object.assign(rows.find((r) => r.id === where.id)!, data),
  },
};

vi.mock('@/lib/db', () => ({
  prisma: { $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) },
}));
vi.mock('@/lib/audit', () => ({ audit: async () => undefined }));

const { applyPayment } = await import('@/lib/billing/invoice-service');

const placeholder = (): Row => ({
  id: 'pending', status: 'PENDING', amount: '1000.00', tdsDeducted: '0',
  gatewayOrderId: 'plink_1', notes: 'Awaiting payment against dispatched invoice',
});

const paid = () => String(invoice.amountPaid);

describe('recording a payment on a sent invoice', () => {
  beforeEach(() => {
    rows = [placeholder()];
    invoice = {
      id: 'inv', number: 'T/1', clientId: 'c', currency: 'INR', fxRate: 1,
      total: '1000.00', dueDate: new Date(Date.now() + 86_400_000),
    };
  });

  it('leaves one successful row, not two', async () => {
    await applyPayment({ invoiceId: 'inv', amount: '1000', gatewayPaymentId: 'pay_1' });
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('SUCCESS');
    expect(paid()).toBe('1000');
  });

  it('counts two part payments once each', async () => {
    await applyPayment({ invoiceId: 'inv', amount: '400', gatewayPaymentId: 'pay_1' });
    expect(invoice.status).toBe('PARTIALLY_PAID');
    expect(paid()).toBe('400');
    await applyPayment({ invoiceId: 'inv', amount: '600', gatewayPaymentId: 'pay_2' });
    expect(rows).toHaveLength(2);
    expect(paid()).toBe('1000');
    expect(invoice.status).toBe('PAID');
  });

  it('ignores a repeat of the same gateway payment', async () => {
    await applyPayment({ invoiceId: 'inv', amount: '400', gatewayPaymentId: 'pay_1' });
    const again = await applyPayment({ invoiceId: 'inv', amount: '400', gatewayPaymentId: 'pay_1' });
    expect(again.duplicate).toBe(true);
    expect(rows).toHaveLength(1);
  });

  it('keeps nothing of the placeholder on a manual receipt', async () => {
    await applyPayment({ invoiceId: 'inv', amount: '1000', method: 'BANK_TRANSFER' });
    expect(rows[0]).toMatchObject({ gatewayOrderId: null, notes: null, method: 'BANK_TRANSFER' });
  });
});
