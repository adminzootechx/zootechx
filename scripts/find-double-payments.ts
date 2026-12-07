/**
 * Lists payments that the old gateway webhook counted twice, and can repair them.
 *
 *   npx tsx scripts/find-double-payments.ts          list only, changes nothing
 *   npx tsx scripts/find-double-payments.ts --fix    remove the extra rows
 *
 * The webhook used to record the receipt and then also mark the "awaiting
 * payment" row successful. Such a row is recognisable exactly: successful, yet
 * with no gateway payment id, nobody who recorded it, and still carrying the
 * note it was created with.
 *
 * --fix marks each extra row FAILED (kept, not deleted, so the history stays)
 * and recalculates the invoice's paid amount, balance and status from the
 * receipts and credit notes that remain. Every change is written to the audit
 * log. Run the list first and check it before fixing.
 */
import { Prisma, PrismaClient, type InvoiceStatus } from '@prisma/client';
import { audit } from '../src/lib/audit';
import { toMinor, toDecimalString } from '../src/lib/billing/money';

const prisma = new PrismaClient();
const fix = process.argv.includes('--fix');

async function main() {
  const rows = await prisma.payment.findMany({
    where: {
      status: 'SUCCESS',
      gatewayPaymentId: null,
      recordedById: null,
      notes: 'Awaiting payment against dispatched invoice',
    },
    orderBy: { paidAt: 'asc' },
    select: {
      id: true, amount: true, currency: true, paidAt: true, invoiceId: true,
      invoice: { select: { number: true, total: true, amountPaid: true, status: true } },
    },
  });

  if (rows.length === 0) {
    console.log('No double-counted payments found.');
    return;
  }

  console.log(`${rows.length} extra payment row(s).${fix ? '' : ' Nothing has been changed.'}\n`);
  for (const r of rows) {
    console.log(
      `${r.invoice.number}: extra ${r.currency} ${r.amount} (row ${r.id}) — ` +
        `invoice total ${r.invoice.total}, shown as paid ${r.invoice.amountPaid}, ${r.invoice.status}`
    );
  }

  if (!fix) {
    console.log('\nRun again with --fix to repair these.');
    return;
  }

  for (const invoiceId of [...new Set(rows.map((r) => r.invoiceId))]) {
    const extra = rows.filter((r) => r.invoiceId === invoiceId);
    await prisma.$transaction(async (tx) => {
      await tx.payment.updateMany({
        where: { id: { in: extra.map((r) => r.id) } },
        data: { status: 'FAILED', notes: 'Duplicate of the gateway receipt; removed by repair script' },
      });

      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      const receipts = await tx.payment.findMany({
        where: { invoiceId, status: 'SUCCESS' },
        select: { amount: true, tdsDeducted: true },
      });
      const credits = await tx.invoice.findMany({
        where: { creditsInvoiceId: invoiceId, kind: 'CREDIT_NOTE', status: { not: 'CANCELLED' } },
        select: { total: true },
      });
      const settled = receipts.reduce(
        (s, p) => s + toMinor(p.amount.toString()) + toMinor(p.tdsDeducted.toString()), 0n
      );
      const credited = credits.reduce((s, c) => s + toMinor(c.total.toString()), 0n);
      const balance = toMinor(invoice.total.toString()) - settled - credited;
      const status: InvoiceStatus = balance <= 0n
        ? 'PAID'
        : settled > 0n ? 'PARTIALLY_PAID'
        : invoice.dueDate < new Date() ? 'OVERDUE' : 'SENT';

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          amountPaid: new Prisma.Decimal(toDecimalString(settled)),
          balanceDue: new Prisma.Decimal(toDecimalString(balance > 0n ? balance : 0n)),
          status,
          paidAt: status === 'PAID' ? invoice.paidAt : null,
        },
      });

      await audit({
        actorId: null,
        action: 'payment.duplicate_repair',
        entity: 'invoice',
        entityId: invoiceId,
        summary: `Removed ${extra.length} duplicate payment row(s) from ${invoice.number}; now ${status}`,
        metadata: { paymentIds: extra.map((r) => r.id) },
      }, tx);

      console.log(`Fixed ${invoice.number}: paid ${toDecimalString(settled)}, balance ${toDecimalString(balance > 0n ? balance : 0n)}, ${status}`);
    });
  }
}

main().finally(() => prisma.$disconnect());
