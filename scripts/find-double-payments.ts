/**
 * Lists payments that the old gateway webhook counted twice. Read-only.
 *
 *   npx tsx scripts/find-double-payments.ts
 *
 * The webhook used to record the receipt and then also mark the "awaiting
 * payment" row successful. Such a row is recognisable exactly: successful, yet
 * with no gateway payment id, nobody who recorded it, and still carrying the
 * note it was created with.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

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
      id: true, amount: true, currency: true, paidAt: true,
      invoice: { select: { number: true, total: true, amountPaid: true, status: true } },
    },
  });

  if (rows.length === 0) {
    console.log('No double-counted payments found.');
    return;
  }

  console.log(`${rows.length} extra payment row(s). Nothing has been changed.\n`);
  for (const r of rows) {
    console.log(
      `${r.invoice.number}: extra ${r.currency} ${r.amount} (row ${r.id}) — ` +
        `invoice total ${r.invoice.total}, shown as paid ${r.invoice.amountPaid}, ${r.invoice.status}`
    );
  }
}

main().finally(() => prisma.$disconnect());
