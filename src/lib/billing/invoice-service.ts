import { Prisma, type AmountBasis, type Currency, type InvoiceKind, type InvoiceStatus } from '@prisma/client';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { allocateInvoiceNumber } from './invoice-number';
import { calculateTax, resolveTaxTreatment, type TaxTreatment } from './gst';
import { toDecimalString, toMinor, toNumber } from './money';

/**
 * Invoice lifecycle service.
 *
 * DRAFT → (approve) → SENT → PARTIALLY_PAID → PAID
 *                        └─→ OVERDUE (by due date)
 *                        └─→ CANCELLED (pre-send only)
 *
 * Once an invoice leaves DRAFT it is locked: a GST tax invoice is a legal
 * document and must not mutate. Corrections are issued as credit notes.
 */

export interface QuickInvoiceInput {
  /** Existing client, or a name to create a lightweight client record from. */
  clientId?: string;
  clientName?: string;
  /** The single amount field from the modal. */
  amount: string | number;
  currency?: Currency;
  /**
   * Set by the invoice form: bill in `currency` as chosen, a tax invoice too.
   * Without it a tax invoice is raised in rupees (recurring schedules).
   */
  billInCurrency?: boolean;
  /** Rupees per one unit of `currency`, as of the issue date. */
  fxRate?: string | number;
  basis?: AmountBasis;
  kind?: InvoiceKind;
  description?: string;
  /** Several lines; when given, `amount` is replaced by their total. */
  items?: Array<{ description: string; amount: string | number }>;
  sacCode?: string;
  gstRate?: number;
  /**
   * AUTO derives the treatment from geography and the client's own setting.
   * EXEMPT charges no GST on this invoice alone and makes it a Bill of Supply.
   */
  taxTreatment?: 'AUTO' | 'EXEMPT';
  discount?: string | number;
  applyTds?: boolean;
  tdsRate?: number;
  issueDate?: Date;
  dueDate?: Date;
  notes?: string;
  terms?: string;
  poNumber?: string;
  paymentTermsLabel?: string;
  sowId?: string;
  sowMilestoneId?: string;
  projectId?: string;
  recurringId?: string;
  /** Skip the approval step and go straight to SENT (used by recurring auto-send). */
  autoIssue?: boolean;
}

export interface QuickInvoiceActor {
  id: string;
  email: string;
  role: import('@prisma/client').Role;
  ip?: string | null;
  userAgent?: string | null;
}

/** Company profile, created on first use so the app never 500s on a fresh DB. */
export async function getCompanyProfile() {
  return prisma.companyProfile.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      legalName: 'XCC Technologies Private Limited',
      tradeName: 'XCC',
      addressLine1: 'Set your address in Settings → Company',
      city: 'Mumbai',
      stateCode: '27',
      stateName: 'Maharashtra',
      postalCode: '400001',
      email: 'billing@xcc.example.com',
      phone: '+91 00000 00000',
    },
  });
}

/**
 * Share the taxable value across the bill's lines in proportion to what was
 * entered on each, so the lines always add up to it exactly (the last line
 * takes the rounding). With no lines given, it is one line for the whole.
 */
export function splitAcrossLines(
  subTotal: bigint,
  lines: Array<{ description: string; entered: bigint }>
): Array<{ description: string; amount: bigint }> {
  if (lines.length <= 1) return [{ description: lines[0]?.description ?? '', amount: subTotal }];
  const entered = lines.reduce((s, l) => s + l.entered, 0n);
  let given = 0n;
  return lines.map((l, i) => {
    const amount = i === lines.length - 1 ? subTotal - given : (subTotal * l.entered) / entered;
    given += amount;
    return { description: l.description, amount };
  });
}

/**
 * THE 2-FIELD ENGINE.
 *
 * Takes a client and an amount and produces a complete, tax-correct draft
 * invoice. Everything else — GST split, place of supply, due date, terms,
 * numbering, company details — comes from stored configuration.
 */
export async function createQuickInvoice(
  input: QuickInvoiceInput,
  actor: QuickInvoiceActor
) {
  const company = await getCompanyProfile();

  // The bill's amount is the total of its lines, whatever was sent with them.
  const lines = (input.items ?? []).map((l) => ({
    description: l.description.trim(),
    entered: toMinor(String(l.amount).replace(/[,\s]/g, '')),
  }));
  if (lines.some((l) => l.entered <= 0n)) throw new Error('Every line needs an amount above zero.');
  if (lines.length) {
    input = { ...input, amount: toDecimalString(lines.reduce((s, l) => s + l.entered, 0n)) };
  }

  // ---- 1. Resolve the client ----
  let client = input.clientId
    ? await prisma.client.findUnique({ where: { id: input.clientId } })
    : null;

  if (!client && input.clientName?.trim()) {
    const name = input.clientName.trim();
    // Reuse an existing client with the same name before creating a duplicate.
    client = await prisma.client.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, deletedAt: null },
    });

    client ??= await prisma.client.create({
      data: {
        name,
        email: '',
        country: 'India',
        currency: input.currency ?? 'INR',
        paymentTermDays: company.defaultPaymentTermDays,
      },
    });
  }

  if (!client) {
    throw new Error('A client is required. Select one from the directory or type a name.');
  }

  // ---- 2. Resolve tax treatment from geography ----
  // A choice made on this invoice beats the client's standing setting, which
  // in turn beats geography. Someone ticking "without GST" on one bill means
  // this bill, not every bill that client will ever get.
  const treatment: TaxTreatment = resolveTaxTreatment({
    companyStateCode: company.stateCode,
    companyCountry: company.country,
    clientStateCode: client.stateCode,
    clientCountry: client.country,
    exportUnderLut: company.exportUnderLut,
    override:
      input.taxTreatment === 'EXEMPT'
        ? 'EXEMPT'
        : ((client.taxTreatmentOverride as TaxTreatment | null) ?? null),
  });

  // ---- 3. Calculate ----
  const kind = input.kind ?? 'TAX_INVOICE';
  const sourceCurrency = input.currency ?? (kind === 'TAX_INVOICE' ? 'INR' : client.currency);
  const currency = kind === 'TAX_INVOICE' && !input.billInCurrency ? 'INR' : sourceCurrency;
  // Recurring schedules may still supply amounts explicitly denominated in USD.
  const inInvoiceCurrency = (value: string | number) => sourceCurrency === 'USD' && currency === 'INR'
    ? new Prisma.Decimal(value).mul(process.env.FX_USD_INR_FALLBACK ?? '86.5').toFixed(2)
    : value;
  const basis = input.basis ?? company.defaultAmountBasis;
  const gstRate = input.gstRate ?? Number(company.defaultGstRate);
  const applyTds = input.applyTds ?? client.applyTds ?? company.applyTdsByDefault;
  const tdsRate = input.tdsRate ?? Number(client.tdsRate ?? company.defaultTdsRate);

  const tax = calculateTax({
    amount: inInvoiceCurrency(input.amount),
    basis,
    gstRate,
    discount: input.discount == null ? undefined : inInvoiceCurrency(input.discount),
    treatment,
    applyTds,
    tdsRate,
  });

  if (tax.subTotal <= 0n) {
    throw new Error('Invoice amount must be greater than zero.');
  }

  // ---- 4. Dates ----
  const issueDate = input.issueDate ?? new Date();
  const dueDate =
    input.dueDate ??
    new Date(issueDate.getTime() + (client.paymentTermDays ?? company.defaultPaymentTermDays) * 86_400_000);

  // ---- 5. FX ----
  const fxRate = resolveFxRate(currency, input.fxRate);

  const description =
    input.description?.trim() ||
    (input.sowId ? 'Professional services as per SOW' : 'Professional services');
  const sacCode = input.sacCode ?? company.defaultSacCode;

  // ---- 6. Persist. Number allocation and insert share one transaction so a
  //         failed insert never burns an invoice number. ----
  const invoice = await prisma.$transaction(async (tx) => {
    const allocated = await allocateInvoiceNumber(tx, {
      kind,
      prefix: company.invoicePrefix,
      issueDate,
    });

    const created = await tx.invoice.create({
      data: {
        kind,
        number: allocated.number,
        fyLabel: allocated.fyLabel,
        seq: allocated.seq,

        clientId: client!.id,
        clientName: client!.name,
        clientLegalName: client!.legalName,
        clientGstin: client!.gstin,
        clientEmail: client!.email || null,
        clientPhone: client!.phone,
        billingAddress: formatAddress(client!),
        placeOfSupply: client!.stateCode ?? company.stateCode,
        companySnapshot: snapshotCompany(company),

        currency,
        fxRate: new Prisma.Decimal(fxRate),
        amountBasis: basis,
        taxTreatment: treatment,
        sacCode,

        enteredAmount: new Prisma.Decimal(toDecimalString(tax.enteredAmount)),
        subTotal: new Prisma.Decimal(toDecimalString(tax.subTotal)),
        discount: new Prisma.Decimal(toDecimalString(tax.discount)),
        gstRate: new Prisma.Decimal(tax.gstRate),
        cgst: new Prisma.Decimal(toDecimalString(tax.cgst)),
        sgst: new Prisma.Decimal(toDecimalString(tax.sgst)),
        igst: new Prisma.Decimal(toDecimalString(tax.igst)),
        taxTotal: new Prisma.Decimal(toDecimalString(tax.taxTotal)),
        roundOff: new Prisma.Decimal(toDecimalString(tax.roundOff)),
        total: new Prisma.Decimal(toDecimalString(tax.total)),
        tdsRate: new Prisma.Decimal(tax.tdsRate),
        tdsAmount: new Prisma.Decimal(toDecimalString(tax.tdsAmount)),
        netReceivable: new Prisma.Decimal(toDecimalString(tax.netReceivable)),
        amountPaid: new Prisma.Decimal(0),
        balanceDue: new Prisma.Decimal(toDecimalString(tax.total)),

        status: 'DRAFT',
        issueDate,
        dueDate,
        notes: input.notes ?? company.defaultNotes,
        terms: input.terms ?? company.defaultTerms,
        poNumber: input.poNumber,
        paymentTermsLabel: input.paymentTermsLabel ?? 'Due on Receipt',

        sowId: input.sowId,
        sowMilestoneId: input.sowMilestoneId,
        projectId: input.projectId,
        recurringId: input.recurringId,
        createdById: actor.id,

        items: {
          create: splitAcrossLines(tax.subTotal, lines).map((line, position) => ({
            description: line.description || description,
            sacCode,
            quantity: new Prisma.Decimal(1),
            unitPrice: new Prisma.Decimal(toDecimalString(line.amount)),
            amount: new Prisma.Decimal(toDecimalString(line.amount)),
            gstRate: new Prisma.Decimal(tax.gstRate),
            position,
          })),
        },
      },
      include: { items: true, client: true },
    });

    await audit(
      {
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'invoice.create',
        entity: 'invoice',
        entityId: created.id,
        summary: `Created ${created.number} for ${client!.name} — ${currency} ${toDecimalString(tax.total)}`,
        metadata: {
          treatment,
          basis,
          gstRate: tax.gstRate,
          entered: toNumber(tax.enteredAmount),
          total: toNumber(tax.total),
        },
        ip: actor.ip,
        userAgent: actor.userAgent,
      },
      tx
    );

    return created;
  });

  return { invoice, tax, client, company };
}

/**
 * Lock and issue the invoice. After this the record is immutable.
 * The caller (dispatch service) attaches the PDF and payment link.
 */
export async function issueInvoice(invoiceId: string, actor: QuickInvoiceActor) {
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId } });
  if (!invoice) throw new Error('Invoice not found.');
  if (invoice.isLocked) return invoice;
  if (invoice.status === 'CANCELLED') throw new Error('Cannot issue a cancelled invoice.');

  const updated = await prisma.invoice.update({
    where: { id: invoiceId },
    data: { status: 'SENT', isLocked: true, sentAt: new Date() },
  });

  await audit({
    actorId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'invoice.issue',
    entity: 'invoice',
    entityId: invoiceId,
    summary: `Issued ${invoice.number} — locked for editing`,
    ip: actor.ip,
  });

  return updated;
}

/**
 * Apply a payment and recompute the invoice balance.
 *
 * Runs in a transaction and re-reads the invoice inside it, so two concurrent
 * webhooks cannot both read balance=X and both mark the invoice PAID.
 */
export async function applyPayment(params: {
  invoiceId: string;
  amount: string | number;
  method?: 'RAZORPAY' | 'STRIPE' | 'BANK_TRANSFER' | 'UPI' | 'CHEQUE' | 'CASH' | 'OTHER';
  gatewayPaymentId?: string;
  gatewayOrderId?: string;
  reference?: string;
  tdsDeducted?: string | number;
  paidAt?: Date;
  notes?: string;
  recordedById?: string;
}) {
  const {
    invoiceId, amount, method = 'BANK_TRANSFER', gatewayPaymentId,
    gatewayOrderId, reference, tdsDeducted = 0, paidAt = new Date(),
    notes, recordedById,
  } = params;

  return prisma.$transaction(async (tx) => {
    // A unique gatewayPaymentId makes webhook replays a no-op.
    if (gatewayPaymentId) {
      const existing = await tx.payment.findUnique({ where: { gatewayPaymentId } });
      if (existing) {
        return { payment: existing, invoice: await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } }), duplicate: true };
      }
    }

    const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });

    // Sending an invoice leaves a PENDING row for the money expected. The
    // receipt takes that row over: adding a second one and also marking the
    // pending one successful counted the same money twice. Every field is
    // written, so nothing of the placeholder survives into the receipt.
    const receipt = {
      invoiceId,
      clientId: invoice.clientId,
      amount: new Prisma.Decimal(toDecimalString(toMinor(amount))),
      currency: invoice.currency,
      fxRate: invoice.fxRate,
      method,
      status: 'SUCCESS' as const,
      gatewayPaymentId: gatewayPaymentId ?? null,
      gatewayOrderId: gatewayOrderId ?? null,
      reference: reference ?? null,
      tdsDeducted: new Prisma.Decimal(toDecimalString(toMinor(tdsDeducted))),
      paidAt,
      notes: notes ?? null,
      recordedById: recordedById ?? null,
    };
    const pending = await tx.payment.findFirst({
      where: { invoiceId, status: 'PENDING' },
      select: { id: true },
    });
    const payment = pending
      ? await tx.payment.update({
          where: { id: pending.id },
          data: { ...receipt, createdAt: new Date() },
        })
      : await tx.payment.create({ data: receipt });

    // Sum every successful receipt, including the TDS the client withheld —
    // TDS is paid to the government on our behalf, so it settles the invoice.
    const receipts = await tx.payment.findMany({
      where: { invoiceId, status: 'SUCCESS' },
      select: { amount: true, tdsDeducted: true },
    });

    const settledMinor = receipts.reduce(
      (sum, r) => sum + toMinor(r.amount.toString()) + toMinor(r.tdsDeducted.toString()),
      0n
    );
    const totalMinor = toMinor(invoice.total.toString());
    const balanceMinor = totalMinor - settledMinor - (await creditedMinor(tx, invoiceId));

    let status: InvoiceStatus;
    if (balanceMinor <= 0n) status = 'PAID';
    else if (settledMinor > 0n) status = 'PARTIALLY_PAID';
    else status = invoice.dueDate < new Date() ? 'OVERDUE' : 'SENT';

    const updated = await tx.invoice.update({
      where: { id: invoiceId },
      data: {
        amountPaid: new Prisma.Decimal(toDecimalString(settledMinor)),
        balanceDue: new Prisma.Decimal(toDecimalString(balanceMinor > 0n ? balanceMinor : 0n)),
        status,
        paidAt: status === 'PAID' ? paidAt : null,
      },
    });

    await audit(
      {
        actorId: recordedById ?? null,
        action: 'payment.record',
        entity: 'invoice',
        entityId: invoiceId,
        summary: `Payment of ${invoice.currency} ${amount} recorded against ${invoice.number} (${status})`,
        metadata: { method, gatewayPaymentId, balance: toNumber(balanceMinor) },
      },
      tx
    );

    return { payment, invoice: updated, duplicate: false };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

/** Total of the credit notes issued against an invoice, in minor units. */
async function creditedMinor(tx: Prisma.TransactionClient, invoiceId: string): Promise<bigint> {
  const notes = await tx.invoice.findMany({
    where: { creditsInvoiceId: invoiceId, kind: 'CREDIT_NOTE', status: { not: 'CANCELLED' } },
    select: { total: true },
  });
  return notes.reduce((sum, n) => sum + toMinor(n.total.toString()), 0n);
}

/**
 * Issue a credit note reversing all or part of an invoice.
 * This is the only legal way to correct an issued tax invoice.
 */
export async function createCreditNote(params: {
  invoiceId: string;
  amount?: string | number;
  reason: string;
  actor: QuickInvoiceActor;
}) {
  const original = await prisma.invoice.findUniqueOrThrow({
    where: { id: params.invoiceId },
    include: { client: true },
  });
  if (original.kind !== 'TAX_INVOICE') {
    throw new Error('A credit note can only be issued against a tax invoice.');
  }
  if (original.status === 'DRAFT' || original.status === 'CANCELLED') {
    throw new Error(`${original.number} has not been issued, so there is nothing to credit.`);
  }
  const company = await getCompanyProfile();

  // Default to a full reversal of the taxable value.
  const creditBase = params.amount ?? original.subTotal.toString();

  const tax = calculateTax({
    amount: creditBase,
    basis: 'EXCLUSIVE',
    gstRate: Number(original.gstRate),
    treatment: original.taxTreatment as TaxTreatment,
    applyTds: false,
  });

  return prisma.$transaction(async (tx) => {
    const allocated = await allocateInvoiceNumber(tx, {
      kind: 'CREDIT_NOTE',
      prefix: company.invoicePrefix,
    });

    // Credits together may not exceed what the invoice was for.
    const already = await creditedMinor(tx, original.id);
    if (already + tax.total > toMinor(original.total.toString())) {
      throw new Error(`That would credit more than ${original.number} was raised for.`);
    }

    const note = await tx.invoice.create({
      data: {
        kind: 'CREDIT_NOTE',
        number: allocated.number,
        fyLabel: allocated.fyLabel,
        seq: allocated.seq,
        clientId: original.clientId,
        clientName: original.clientName,
        clientLegalName: original.clientLegalName,
        clientGstin: original.clientGstin,
        clientEmail: original.clientEmail,
        clientPhone: original.clientPhone,
        billingAddress: original.billingAddress,
        placeOfSupply: original.placeOfSupply,
        companySnapshot: original.companySnapshot as Prisma.InputJsonValue,
        currency: original.currency,
        fxRate: original.fxRate,
        amountBasis: 'EXCLUSIVE',
        taxTreatment: original.taxTreatment,
        sacCode: original.sacCode,
        enteredAmount: new Prisma.Decimal(toDecimalString(tax.enteredAmount)),
        subTotal: new Prisma.Decimal(toDecimalString(tax.subTotal)),
        gstRate: new Prisma.Decimal(tax.gstRate),
        cgst: new Prisma.Decimal(toDecimalString(tax.cgst)),
        sgst: new Prisma.Decimal(toDecimalString(tax.sgst)),
        igst: new Prisma.Decimal(toDecimalString(tax.igst)),
        taxTotal: new Prisma.Decimal(toDecimalString(tax.taxTotal)),
        roundOff: new Prisma.Decimal(toDecimalString(tax.roundOff)),
        total: new Prisma.Decimal(toDecimalString(tax.total)),
        netReceivable: new Prisma.Decimal(toDecimalString(tax.total)),
        balanceDue: new Prisma.Decimal(0),
        status: 'SENT',
        isLocked: true,
        issueDate: new Date(),
        dueDate: new Date(),
        notes: `Credit note against ${original.number}. Reason: ${params.reason}`,
        creditsInvoiceId: original.id,
        createdById: params.actor.id,
        items: {
          create: [
            {
              description: `Credit against invoice ${original.number} — ${params.reason}`,
              sacCode: original.sacCode,
              quantity: new Prisma.Decimal(1),
              unitPrice: new Prisma.Decimal(toDecimalString(tax.subTotal)),
              amount: new Prisma.Decimal(toDecimalString(tax.subTotal)),
              gstRate: new Prisma.Decimal(tax.gstRate),
            },
          ],
        },
      },
    });

    await audit(
      {
        actorId: params.actor.id,
        actorEmail: params.actor.email,
        actorRole: params.actor.role,
        action: 'invoice.credit_note',
        entity: 'invoice',
        entityId: note.id,
        summary: `Credit note ${note.number} issued against ${original.number}`,
        metadata: { reason: params.reason, originalInvoice: original.number },
      },
      tx
    );

    // The credit reduces what the client still owes on the original. Only
    // the balance and status move; the issued invoice's own figures stay.
    const receipts = await tx.payment.findMany({
      where: { invoiceId: original.id, status: 'SUCCESS' },
      select: { amount: true, tdsDeducted: true },
    });
    const settled = receipts.reduce(
      (sum, p) => sum + toMinor(p.amount.toString()) + toMinor(p.tdsDeducted.toString()),
      0n
    );
    const balance = toMinor(original.total.toString()) - settled - (already + tax.total);
    const status: InvoiceStatus = balance <= 0n
      ? 'PAID'
      : settled > 0n ? 'PARTIALLY_PAID'
      : original.status === 'OVERDUE' || original.dueDate < new Date() ? 'OVERDUE' : original.status;
    await tx.invoice.update({
      where: { id: original.id },
      data: {
        balanceDue: new Prisma.Decimal(toDecimalString(balance > 0n ? balance : 0n)),
        status,
        paidAt: balance <= 0n ? original.paidAt ?? new Date() : original.paidAt,
      },
    });

    return note;
  });
}

/**
 * Raise the real tax invoice from a proforma.
 *
 * A proforma asks a client for money before the work is billed; it carries no
 * GST liability, is not revenue, and is never chased as a receivable. Once the
 * money arrives the sale is real and has to be recorded on a document that is
 * numbered in the tax series and can be filed.
 *
 * The figures are copied rather than recalculated, so the client is billed the
 * amount they were quoted and agreed to — a rate or a place of supply that
 * changed in between must not silently change the total. The new invoice opens
 * as a DRAFT so it can be checked and sent like any other.
 */
export async function convertProformaToTaxInvoice(
  proformaId: string,
  actor: QuickInvoiceActor
) {
  const proforma = await prisma.invoice.findUniqueOrThrow({
    where: { id: proformaId },
    include: { items: true, convertedTo: { select: { id: true, number: true } } },
  });

  if (proforma.kind !== 'PROFORMA') {
    throw new Error(`${proforma.number} is not a proforma.`);
  }
  if (proforma.convertedTo.length > 0) {
    throw new Error(
      `${proforma.number} was already converted into ${proforma.convertedTo[0].number}.`
    );
  }
  if (proforma.status === 'CANCELLED') {
    throw new Error(`${proforma.number} is cancelled.`);
  }

  // Use the rate captured when the client received the quote.
  const inRupees = (value: Prisma.Decimal) => proforma.currency === 'INR'
    ? value : value.mul(proforma.fxRate).toDecimalPlaces(2);
  const total = inRupees(proforma.total);
  const taxTotal = inRupees(proforma.cgst).plus(inRupees(proforma.sgst)).plus(inRupees(proforma.igst));

  const company = await getCompanyProfile();
  const issueDate = new Date();

  return prisma.$transaction(async (tx) => {
    const allocated = await allocateInvoiceNumber(tx, {
      kind: 'TAX_INVOICE',
      prefix: company.invoicePrefix,
      issueDate,
    });

    const invoice = await tx.invoice.create({
      data: {
        kind: 'TAX_INVOICE',
        number: allocated.number,
        fyLabel: allocated.fyLabel,
        seq: allocated.seq,

        clientId: proforma.clientId,
        clientName: proforma.clientName,
        clientLegalName: proforma.clientLegalName,
        clientGstin: proforma.clientGstin,
        clientEmail: proforma.clientEmail,
        clientPhone: proforma.clientPhone,
        billingAddress: proforma.billingAddress,
        placeOfSupply: proforma.placeOfSupply,
        companySnapshot: proforma.companySnapshot as Prisma.InputJsonValue,

        currency: 'INR',
        fxRate: 1,
        amountBasis: proforma.amountBasis,
        taxTreatment: proforma.taxTreatment,
        sacCode: proforma.sacCode,

        enteredAmount: inRupees(proforma.enteredAmount),
        subTotal: inRupees(proforma.subTotal),
        discount: inRupees(proforma.discount),
        gstRate: proforma.gstRate,
        cgst: inRupees(proforma.cgst),
        sgst: inRupees(proforma.sgst),
        igst: inRupees(proforma.igst),
        taxTotal,
        roundOff: total.minus(inRupees(proforma.subTotal)).minus(taxTotal),
        total,
        tdsRate: proforma.tdsRate,
        tdsAmount: inRupees(proforma.tdsAmount),
        netReceivable: total.minus(inRupees(proforma.tdsAmount)),
        amountPaid: new Prisma.Decimal(0),
        balanceDue: total,

        status: 'DRAFT',
        issueDate,
        dueDate: proforma.dueDate,
        notes: proforma.notes,
        terms: proforma.terms,
        poNumber: proforma.poNumber,
        paymentTermsLabel: proforma.paymentTermsLabel,

        sowId: proforma.sowId,
        sowMilestoneId: proforma.sowMilestoneId,
        projectId: proforma.projectId,
        proformaInvoiceId: proforma.id,
        createdById: actor.id,

        items: {
          create: proforma.items.map((item) => ({
            description: item.description,
            sacCode: item.sacCode,
            quantity: item.quantity,
            unitPrice: inRupees(item.unitPrice),
            amount: inRupees(item.amount),
            gstRate: item.gstRate,
          })),
        },
      },
    });

    await audit(
      {
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'invoice.proforma_convert',
        entity: 'invoice',
        entityId: invoice.id,
        summary: `Tax invoice ${invoice.number} raised from proforma ${proforma.number}`,
        metadata: { proformaId: proforma.id, proformaNumber: proforma.number },
      },
      tx
    );

    return invoice;
  });
}

export async function cancelInvoice(invoiceId: string, reason: string, actor: QuickInvoiceActor) {
  const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });

  if (invoice.isLocked) {
    throw new Error(
      `${invoice.number} has already been issued and cannot be cancelled. Issue a credit note instead.`
    );
  }

  const updated = await prisma.invoice.update({
    where: { id: invoiceId },
    data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason },
  });

  await audit({
    actorId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: 'invoice.cancel',
    entity: 'invoice',
    entityId: invoiceId,
    summary: `Cancelled draft ${invoice.number}: ${reason}`,
  });

  return updated;
}

/** Flip past-due SENT/PARTIALLY_PAID invoices to OVERDUE. Called by the cron job. */
export async function markOverdueInvoices(): Promise<number> {
  const result = await prisma.invoice.updateMany({
    where: {
      status: { in: ['SENT', 'PARTIALLY_PAID'] },
      dueDate: { lt: new Date() },
      kind: 'TAX_INVOICE',
    },
    data: { status: 'OVERDUE' },
  });
  return result.count;
}

// ---------- helpers ----------

function formatAddress(client: {
  addressLine1?: string | null; addressLine2?: string | null;
  city?: string | null; stateName?: string | null;
  postalCode?: string | null; country?: string | null;
}): string {
  return [
    client.addressLine1,
    client.addressLine2,
    [client.city, client.stateName].filter(Boolean).join(', '),
    client.postalCode,
    client.country,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * The company as it stood when an invoice was issued. Readers should treat it
 * as Partial<CompanySnapshot>: an invoice issued before a field was added to
 * the snapshot simply does not have it.
 */
export type CompanySnapshot = ReturnType<typeof snapshotCompany>;

function snapshotCompany(company: Awaited<ReturnType<typeof getCompanyProfile>>) {
  return {
    legalName: company.legalName,
    tradeName: company.tradeName,
    gstin: company.gstin,
    pan: company.pan,
    cin: company.cin,
    address: [company.addressLine1, company.addressLine2, `${company.city}, ${company.stateName} ${company.postalCode}`, company.country]
      .filter(Boolean)
      .join('\n'),
    stateCode: company.stateCode,
    stateName: company.stateName,
    email: company.email,
    phone: company.phone,
    website: company.website,
    logoUrl: company.logoUrl,
    bank: {
      name: company.bankName,
      accountName: company.bankAccountName,
      accountNumber: company.bankAccountNumber,
      ifsc: company.bankIfsc,
      swift: company.bankSwift,
      upi: company.upiId,
      branch: company.bankBranch,
    },
  };
}

/**
 * Rupees per unit of the invoice currency. INR is 1. Another currency needs
 * the rate it was raised at; USD falls back to the configured rate.
 */
export function resolveFxRate(currency: string, entered?: string | number): number {
  if (currency === 'INR') return 1;
  const typed = entered === undefined || entered === '' ? NaN : Number(String(entered).replace(/[,\s]/g, ''));
  if (Number.isFinite(typed) && typed > 0 && typed < 1_000_000) return Number(typed.toFixed(6));
  if (entered !== undefined && entered !== '') throw new Error('Enter the exchange rate as a number above zero.');
  if (currency === 'USD') return Number(process.env.FX_USD_INR_FALLBACK ?? 86.5);
  throw new Error(`Enter how many rupees one ${currency} is worth.`);
}
