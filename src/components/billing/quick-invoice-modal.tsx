'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ChevronsUpDown, Copy, ExternalLink, FileText, Loader2, Mail, MessageCircle, Plus, Receipt, Send, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch, Separator } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { cn, formatDate } from '@/lib/utils';
import { formatMoney } from '@/lib/billing/money';
import { MoneyInput } from '@/components/ui/currency-picker';
import {
  createQuickInvoiceAction, previewQuickInvoice,
  approveAndSendAction, searchClientsAction,
} from '@/server/actions/billing';

/**
 * THE 2-FIELD QUICK INVOICE.
 *
 * Step 1 needs only a client and an amount. Everything below the
 * fold is a live, server-computed preview of what those two inputs produce.
 * Step 2 is the "Approve & Send" confirmation. Step 3 shows the result.
 *
 * Nothing is saved until step 2 is confirmed (approve, or save as draft), so
 * going Back to change something cannot leave a second invoice behind.
 */

interface ClientOption {
  id: string; name: string; email: string;
  stateName: string | null; currency: string;
}

interface Preview {
  treatment: string; gstRate: number;
  subTotal: string; cgst: string; sgst: string; igst: string;
  taxTotal: string; roundOff: string; total: string;
  tdsRate: number; tdsAmount: string; netReceivable: string;
  applyTds: boolean;
  clientLabel: string; placeOfSupply: string | null;
  nextNumber: string; dueDate: string; currency: string;
}

const TREATMENT_COPY: Record<string, string> = {
  INTRA_STATE: 'Same state — CGST + SGST',
  INTER_STATE: 'Different state — IGST',
  EXPORT_LUT: 'Export under LUT — zero rated',
  EXPORT_WITH_TAX: 'Export with IGST paid',
  EXEMPT: 'Exempt supply',
};

/**
 * Opens the invoice modal directly, with no menu in between.
 *
 * Used where the surrounding copy has already said this is about invoicing —
 * offering "Quick action" there would ask the reader to choose again after
 * they have chosen.
 */
export function QuickInvoiceButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} className={cn('hidden sm:inline-flex', className)}>
        <Plus />
        Quick invoice
      </Button>
      <Button size="icon" variant="ghost" onClick={() => setOpen(true)} className="sm:hidden" aria-label="Quick invoice">
        <Receipt className="h-4 w-4" />
      </Button>
      <QuickInvoiceModal open={open} onOpenChange={setOpen} />
    </>
  );
}

export function QuickInvoiceModal({
  open, onOpenChange, defaultClientId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultClientId?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [step, setStep] = useState<'input' | 'review' | 'done'>('input');

  // The two fields.
  const [clientId, setClientId] = useState(defaultClientId ?? '');
  const [clientName, setClientName] = useState('');
  const [amount, setAmount] = useState('');

  // Optional overrides, collapsed by default.
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [basis, setBasis] = useState<'EXCLUSIVE' | 'INCLUSIVE'>('EXCLUSIVE');
  // AUTO lets geography decide (CGST+SGST, IGST, or export). EXEMPT charges
  // nothing on this invoice alone and issues a Bill of Supply.
  const [taxTreatment, setTaxTreatment] = useState<'AUTO' | 'EXEMPT'>('AUTO');
  const [kind, setKind] = useState<'TAX_INVOICE' | 'PROFORMA'>('TAX_INVOICE');
  // A proforma may be in INR or USD; unset means the client's own currency.
  // Unset means the client's own currency (rupees for a tax invoice).
  const [chosenCurrency, setChosenCurrency] = useState<string | null>(null);
  // Rupees for one unit of the chosen currency; needed for anything but INR.
  const [fxRate, setFxRate] = useState('');
  const [description, setDescription] = useState('');
  // Lines after the first. The first is the Description and Amount above them.
  const [extraLines, setExtraLines] = useState<Array<{ description: string; amount: string }>>([]);
  // undefined = inherit the client's TDS setting; a boolean is an explicit
  // override for this invoice only.
  const [applyTds, setApplyTds] = useState<boolean | undefined>(undefined);

  const [clients, setClients] = useState<ClientOption[]>([]);
  const [clientQuery, setClientQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const [created, setCreated] = useState<{ invoiceId: string; number: string } | null>(null);
  const [sendEmail, setSendEmail] = useState(false);
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const sending = sendEmail || sendWhatsApp;
  const [result, setResult] = useState<{ paymentUrl: string | null; viewUrl: string; channels: string[] } | null>(null);

  const pickerRef = useRef<HTMLDivElement>(null);

  const reset = useCallback(() => {
    setStep('input');
    setClientId(defaultClientId ?? '');
    setClientName('');
    setAmount('');
    setDescription('');
    setExtraLines([]);
    setPreview(null);
    setCreated(null);
    setResult(null);
    setSendEmail(false);
    setSendWhatsApp(false);
    setShowAdvanced(false);
    setApplyTds(undefined);
    setBasis('EXCLUSIVE');
  }, [defaultClientId]);

  useEffect(() => {
    if (!open) setTimeout(reset, 200);
  }, [open, reset]);

  // Load the client directory when the picker opens or the query changes.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      searchClientsAction(clientQuery).then(setClients).catch(() => setClients([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [clientQuery, open]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const toNumber = (v: string) => Number(v.replace(/[,\s]/g, '')) || 0;
  const multiLine = extraLines.length > 0;
  const totalAmount = multiLine
    ? String(Math.round([amount, ...extraLines.map((l) => l.amount)].reduce((s, v) => s + toNumber(v), 0) * 100) / 100)
    : amount;
  const linesComplete = !multiLine || [amount, ...extraLines.map((l) => l.amount)].every((v) => toNumber(v) > 0);

  // Live tax preview, debounced.
  useEffect(() => {
    const numeric = Number(totalAmount.replace(/[,\s]/g, ''));
    if (!numeric || numeric <= 0 || (!clientId && !clientName.trim())) {
      setPreview(null);
      return;
    }

    setPreviewing(true);
    let stale = false;
    const timer = setTimeout(async () => {
      const res = await previewQuickInvoice({
        clientId: clientId || undefined,
        clientName: clientName || undefined,
        amount: totalAmount,
        basis,
        taxTreatment,
        applyTds,
        kind,
        currency: chosenCurrency ?? undefined,
      });
      if (stale) return;
      if (res.ok && res.data) setPreview(res.data as Preview);
      setPreviewing(false);
    }, 350);

    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [totalAmount, clientId, clientName, basis, taxTreatment, applyTds, kind, chosenCurrency]);

  const selectedClient = clients.find((c) => c.id === clientId);
  // What will actually happen: the explicit override if the user set one,
  // otherwise whatever the server resolved from the client's configuration.
  const effectiveTds = applyTds ?? preview?.applyTds ?? false;
  const displayClient = selectedClient?.name || clientName;
  const currency = chosenCurrency ?? (kind === 'TAX_INVOICE' ? 'INR' : selectedClient?.currency ?? 'INR');
  const rateOk = currency === 'INR' || Number(fxRate.replace(/[,\s]/g, '')) > 0;
  const canContinue = Boolean(preview && linesComplete && rateOk && (clientId || clientName.trim()) && Number(totalAmount.replace(/[,\s]/g, '')) > 0);

  const create = async () => {
    const res = await createQuickInvoiceAction({
      clientId: clientId || undefined,
      clientName: clientId ? undefined : clientName,
      amount: totalAmount,
      currency,
      fxRate: currency === 'INR' ? undefined : fxRate.trim() || undefined,
      basis,
      taxTreatment,
      kind,
      description: description || undefined,
      items: multiLine
        ? [{ description, amount }, ...extraLines]
        : undefined,
      applyTds,
    });

    if (!res.ok || !res.data) {
      toast({ title: 'Could not create invoice', description: res.error, variant: 'error' });
      return null;
    }
    return { invoiceId: res.data.invoiceId, number: res.data.number };
  };

  const openInvoice = (invoiceId: string) => {
    onOpenChange(false);
    router.push(`/invoices/${invoiceId}`);
  };

  /**
   * The PDF opens as soon as the document exists. The tab is opened during the
   * click itself, while the browser still allows it, and pointed at the PDF
   * once the server answers; a pop-up opened after an await would be blocked.
   */
  const reservePdfTab = () => window.open('about:blank', '_blank');
  const showPdf = (tab: Window | null, invoiceId: string | null) => {
    if (!tab) return;
    if (invoiceId) tab.location.href = `/api/invoices/${invoiceId}/pdf`;
    else tab.close();
  };

  const handleSaveDraft = () => {
    const tab = reservePdfTab();
    startTransition(async () => {
      const draft = await create();
      showPdf(tab, draft?.invoiceId ?? null);
      if (!draft) return;
      toast({ title: `${draft.number} saved as a draft`, variant: 'success' });
      openInvoice(draft.invoiceId);
    });
  };

  const handleSend = () => {
    const tab = reservePdfTab();
    startTransition(async () => {
      const invoice = await create();
      showPdf(tab, invoice?.invoiceId ?? null);
      if (!invoice) return;

      const res = await approveAndSendAction(invoice.invoiceId, { sendEmail, sendWhatsApp });
      if (!res.ok || !res.data) {
        // The draft exists now. Retrying here would raise another one, so
        // carry on from the draft itself.
        toast({
          title: `${invoice.number} was saved as a draft, but ${sending ? 'not sent' : 'not approved'}`,
          description: res.error,
          variant: 'error',
        });
        openInvoice(invoice.invoiceId);
        return;
      }
      setCreated(invoice);
      setResult(res.data);
      setStep('done');
      toast({
        title: `${invoice.number} ${res.data.channels.length ? 'sent' : 'approved'}`,
        description: res.data.channels.length
          ? `Delivered via ${res.data.channels.join(' and ')}.`
          : sending
            ? 'No delivery channel was available for this client.'
            : 'Nothing was sent to the client.',
        variant: 'success',
      });
      router.refresh();
    });
  };

  const copy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: `${label} copied`, variant: 'success' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto scrollbar-thin">
        {step === 'input' && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                Quick invoice
              </DialogTitle>
              <DialogDescription>
                A client and an amount are enough. Tax, numbering, terms and the payment link are applied automatically.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              {/* FIELD 1 — Client */}
              <div ref={pickerRef} className="relative space-y-1.5">
                <Label htmlFor="qi-client">Client</Label>
                <div className="relative">
                  <Input
                    id="qi-client"
                    value={clientId ? (selectedClient?.name ?? '') : clientName}
                    onChange={(e) => {
                      setClientId('');
                      setClientName(e.target.value);
                      setClientQuery(e.target.value);
                      setPickerOpen(true);
                    }}
                    onFocus={() => setPickerOpen(true)}
                    placeholder="Select from directory or type a new name"
                    autoComplete="off"
                    className="pr-9"
                  />
                  <ChevronsUpDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                </div>

                {pickerOpen && clients.length > 0 && (
                  <div className="absolute left-0 right-0 top-[68px] z-50 max-h-56 overflow-y-auto scrollbar-thin rounded-md border bg-popover p-1 shadow-lg">
                    {clients.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setClientId(c.id);
                          setClientName(c.name);
                          setPickerOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                      >
                        <Check className={cn('h-3.5 w-3.5 shrink-0', clientId === c.id ? 'opacity-100' : 'opacity-0')} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{c.name}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {c.stateName ?? 'No place of supply set'} · {kind === 'TAX_INVOICE' ? 'INR' : c.currency}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {!clientId && clientName.trim() && (
                  <p className="text-xs text-muted-foreground">
                    No match selected — a new client record will be created.
                  </p>
                )}
              </div>

              {/* FIELD 2 — Amount */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="qi-amount">{multiLine ? 'Line 1 amount' : 'Total amount'}</Label>
                  {/*
                    Only meaningful when tax is being charged — with no GST
                    there is nothing for the amount to include or exclude.
                    Reworded from "Excluding GST" because that sat next to a
                    "Without GST" button and read as the same choice twice.
                  */}
                  {taxTreatment === 'AUTO' && (
                    <button
                      type="button"
                      onClick={() => setBasis((b) => (b === 'EXCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE'))}
                      className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                      {basis === 'EXCLUSIVE' ? 'Amount excludes tax' : 'Amount includes tax'}
                    </button>
                  )}
                </div>
                <MoneyInput
                  id="qi-amount"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="100000"
                  autoFocus
                  className="h-11 [&_input]:text-lg [&_input]:font-medium"
                  currency={currency}
                  onCurrencyChange={(c) => {
                    setChosenCurrency(c);
                    setFxRate(c === 'USD' ? '86.50' : '');
                  }}
                />
                {currency !== 'INR' && (
                  <div className="mt-2 space-y-1.5 rounded-md border bg-muted/30 p-3">
                    <Label htmlFor="qi-fx">Exchange rate</Label>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="shrink-0 text-muted-foreground">1 {currency} =</span>
                      <MoneyInput
                        id="qi-fx" currency="INR" fixed placeholder="e.g. 90.25"
                        value={fxRate} onChange={(e) => setFxRate(e.target.value)}
                        className="max-w-48"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Today&apos;s rate to rupees. GST is reported in rupees at this rate.
                      {currency !== 'USD' && ' Online payment is set up for INR and USD only, so the client pays this one by bank transfer.'}
                    </p>
                  </div>
                )}
              </div>

              {/* What is being billed: on the main form, not tucked away. */}
              <div className="space-y-1.5">
                <Label htmlFor="qi-desc">Description</Label>
                <Input
                  id="qi-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What is this bill for? e.g. Website design — phase 1"
                  maxLength={500}
                />
                <p className="text-xs text-muted-foreground">
                  Printed on the {kind === 'PROFORMA' ? 'proforma' : 'invoice'}. Left empty, it reads
                  “Professional services”.
                </p>
              </div>

              {/* More lines on the same bill. */}
              {extraLines.map((line, i) => (
                <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`qi-line-${i}`}>Line {i + 2}</Label>
                    <Input
                      id={`qi-line-${i}`}
                      value={line.description}
                      maxLength={500}
                      placeholder="What is this line for?"
                      onChange={(e) => setExtraLines((ls) => ls.map((l, j) => (j === i ? { ...l, description: e.target.value } : l)))}
                    />
                  </div>
                  <Input
                    aria-label={`Line ${i + 2} amount`}
                    value={line.amount}
                    inputMode="decimal"
                    placeholder="Amount"
                    className="tabular"
                    onChange={(e) => setExtraLines((ls) => ls.map((l, j) => (j === i ? { ...l, amount: e.target.value } : l)))}
                  />
                  <Button
                    type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 2}`}
                    onClick={() => setExtraLines((ls) => ls.filter((_, j) => j !== i))}
                  >
                    <X />
                  </Button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                {extraLines.length < 19 && (
                  <button
                    type="button"
                    onClick={() => setExtraLines((ls) => [...ls, { description: '', amount: '' }])}
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    + Add another line
                  </button>
                )}
                {multiLine && (
                  <span className="text-sm text-muted-foreground">
                    Total <span className="font-medium tabular text-foreground">{formatMoney(totalAmount, currency)}</span>
                  </span>
                )}
              </div>

              {/* FIELD 3 — Document */}
              <div className="space-y-1.5">
                <Label>Document</Label>
                <div className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1">
                  <TaxChoice
                    active={kind === 'TAX_INVOICE'}
                    onClick={() => setKind('TAX_INVOICE')}
                    title="Invoice"
                    note="Bills the sale"
                  />
                  <TaxChoice
                    active={kind === 'PROFORMA'}
                    onClick={() => setKind('PROFORMA')}
                    title="Proforma"
                    note="Asks for payment"
                  />
                </div>
                {kind === 'PROFORMA' && (
                  <p className="text-xs text-muted-foreground">
                    A proforma asks for money before the sale is billed — for an advance, or
                    for a client who needs a document to raise a purchase order. It carries no
                    GST liability, is not counted as revenue and is never chased as overdue.
                    Raise the tax invoice from it once you are paid.
                  </p>
                )}
              </div>

              {/* FIELD 4 — Tax */}
              <div className="space-y-1.5">
                <Label>Tax</Label>
                <div className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1">
                  <TaxChoice
                    active={taxTreatment === 'AUTO'}
                    onClick={() => setTaxTreatment('AUTO')}
                    title="With GST"
                    note={kind === 'PROFORMA' ? 'GST shown' : 'Tax invoice'}
                  />
                  <TaxChoice
                    active={taxTreatment === 'EXEMPT'}
                    onClick={() => setTaxTreatment('EXEMPT')}
                    title="Without GST"
                    note={kind === 'PROFORMA' ? 'No GST shown' : 'Bill of supply'}
                  />
                </div>
                {taxTreatment === 'EXEMPT' && (
                  <p className="text-xs text-muted-foreground">
                    No GST is charged and the PDF is headed{' '}
                    <span className="font-medium text-foreground">Bill of Supply</span>, which is
                    the correct document when no tax is levied. A taxable supply must carry GST.
                  </p>
                )}
              </div>

              {/* Live preview */}
              {(preview || previewing) && (
                <div className="rounded-lg border bg-muted/40 p-3.5">
                  {previewing && !preview ? (
                    <div className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Calculating…
                    </div>
                  ) : preview ? (
                    <div className="space-y-1.5 text-sm">
                      <div className="mb-2.5 flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">{preview.nextNumber}</Badge>
                        <Badge variant="outline">{TREATMENT_COPY[preview.treatment] ?? preview.treatment}</Badge>
                        {preview.placeOfSupply && (
                          <span className="text-xs text-muted-foreground">
                            Client&apos;s state: {preview.placeOfSupply}
                          </span>
                        )}
                      </div>

                      <Row label="Taxable value" value={formatMoney(preview.subTotal, currency)} />
                      {Number(preview.cgst) > 0 && (
                        <>
                          <Row label={`CGST @ ${(preview.gstRate / 2).toFixed(2)}%`} value={formatMoney(preview.cgst, currency)} muted />
                          <Row label={`SGST @ ${(preview.gstRate / 2).toFixed(2)}%`} value={formatMoney(preview.sgst, currency)} muted />
                        </>
                      )}
                      {Number(preview.igst) > 0 && (
                        <Row label={`IGST @ ${preview.gstRate.toFixed(2)}%`} value={formatMoney(preview.igst, currency)} muted />
                      )}
                      {preview.gstRate === 0 && (
                        <Row label="GST (zero-rated)" value={formatMoney('0', currency)} muted />
                      )}
                      {Math.abs(Number(preview.roundOff)) > 0.001 && (
                        <Row label="Round off" value={formatMoney(preview.roundOff, currency)} muted />
                      )}

                      <Separator className="my-2" />
                      <div className="flex items-center justify-between">
                        <span className="font-medium">Total payable</span>
                        <span className="text-lg font-semibold tabular">{formatMoney(preview.total, currency)}</span>
                      </div>

                      {Number(preview.tdsAmount) > 0 && (
                        <>
                          <Row label={`Less TDS @ ${preview.tdsRate}% (194J)`} value={`− ${formatMoney(preview.tdsAmount, currency)}`} muted />
                          <div className="flex items-center justify-between pt-0.5">
                            <span className="text-xs font-medium">Expected in bank</span>
                            <span className="text-sm font-semibold tabular">{formatMoney(preview.netReceivable, currency)}</span>
                          </div>
                        </>
                      )}

                      <p className="pt-1.5 text-xs text-muted-foreground">
                        Due {formatDate(preview.dueDate)}
                      </p>
                    </div>
                  ) : null}
                </div>
              )}

              {/* Advanced */}
              <button
                type="button"
                onClick={() => setShowAdvanced((s) => !s)}
                className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                {showAdvanced ? 'Hide' : 'Show'} optional details
              </button>

              {showAdvanced && (
                <div className="space-y-3 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <Label htmlFor="qi-tds">Client deducts TDS</Label>
                      <p className="text-xs text-muted-foreground">
                        {preview && applyTds === undefined && preview.applyTds
                          ? `${preview.tdsRate}% u/s 194J — from this client's settings`
                          : 'Deducted u/s 194J on the taxable value, not the total'}
                      </p>
                    </div>
                    <Switch id="qi-tds" checked={effectiveTds} onCheckedChange={setApplyTds} />
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={() => setStep('review')} disabled={!canContinue || previewing}>
                Continue
              </Button>
            </DialogFooter>
          </>
        )}

        {step === 'review' && preview && (
          <>
            <DialogHeader>
              <DialogTitle>{sending ? <>Approve &amp; send</> : 'Approve'}</DialogTitle>
              <DialogDescription>
                Nothing is saved yet.{' '}
                {kind === 'PROFORMA'
                  ? 'A proforma is a request for payment, so it can be replaced if the figures change.'
                  : 'Approving locks it — corrections then need a credit note.'}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="rounded-lg border p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{displayClient}</p>
                    <p className="text-xs text-muted-foreground">
                      {preview.nextNumber} · due {formatDate(preview.dueDate)}
                    </p>
                  </div>
                  <p className="shrink-0 text-xl font-semibold tabular">
                    {formatMoney(preview.total, currency)}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <ChannelRow
                  icon={Mail}
                  title="Email"
                  subtitle={currency === 'INR' || currency === 'USD' ? 'PDF invoice attached, with a pay-now button' : 'PDF invoice attached; the client pays by bank transfer'}
                  checked={sendEmail}
                  onChange={setSendEmail}
                />
                <ChannelRow
                  icon={MessageCircle}
                  title="WhatsApp"
                  subtitle="Sent using the approved invoice template"
                  checked={sendWhatsApp}
                  onChange={setSendWhatsApp}
                />
              </div>

              <div className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
                <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {currency === 'INR' || currency === 'USD'
                    ? 'A print-ready PDF and a payment link are generated on approval, and a pending receivable is opened in the payments ledger.'
                    : `A print-ready PDF is generated on approval. Online payment is not set up for ${currency}, so there is no payment link: the client pays by bank transfer.`}
                  {' '}Switch on Email or WhatsApp to send it to the client now.
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setStep('input')} disabled={pending}>
                Back
              </Button>
              <Button variant="outline" onClick={handleSaveDraft} disabled={pending}>
                Save draft
              </Button>
              <Button onClick={handleSend} loading={pending}>
                {sending ? <Send /> : <Check />}
                {sending ? <>Approve &amp; send</> : 'Approve'}
              </Button>
            </DialogFooter>
          </>
        )}

        {step === 'done' && created && result && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-success/15">
                  <Check className="h-3.5 w-3.5 text-success" />
                </span>
                {created.number} {result.channels.length ? 'sent' : 'approved'}
              </DialogTitle>
              <DialogDescription>
                {result.channels.length
                  ? `Queued for delivery via ${result.channels.join(' and ')}.`
                  : sending
                    ? 'The invoice was issued, but the client has no email or phone on file.'
                    : 'Nothing was sent to the client. Copy a link below to share it yourself.'}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              {result.paymentUrl && <LinkRow label="Payment link" url={result.paymentUrl} onCopy={copy} />}
              <LinkRow label="Client view" url={result.viewUrl} onCopy={copy} />
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => { reset(); }}>
                Create another
              </Button>
              <Button
                onClick={() => {
                  onOpenChange(false);
                  router.push(`/invoices/${created.invoiceId}`);
                }}
              >
                View invoice
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * One half of the tax choice. A segmented pair rather than a checkbox: both
 * options are legitimate documents, and neither is a modifier of the other.
 */
function TaxChoice({
  active, onClick, title, note,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  note: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'rounded-md px-3 py-2 text-left transition-colors',
        active ? 'bg-background shadow-sm' : 'hover:bg-background/60'
      )}
    >
      <span className={cn('block text-sm', active ? 'font-medium' : 'text-muted-foreground')}>
        {title}
      </span>
      <span className="block text-[11px] text-muted-foreground">{note}</span>
    </button>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={cn('flex items-center justify-between', muted && 'text-muted-foreground')}>
      <span className="text-xs">{label}</span>
      <span className="text-sm tabular">{value}</span>
    </div>
  );
}

function ChannelRow({
  icon: Icon, title, subtitle, checked, onChange,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string; subtitle: string;
  checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between rounded-lg border p-3">
      <div className="flex min-w-0 items-center gap-3">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="text-sm font-medium">{title}</p>
          <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function LinkRow({
  label, url, onCopy,
}: {
  label: string; url: string; onCopy: (text: string, label: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border p-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="truncate text-sm">{url}</p>
      </div>
      <Button size="icon" variant="ghost" onClick={() => onCopy(url, label)} aria-label={`Copy ${label}`}>
        <Copy className="h-3.5 w-3.5" />
      </Button>
      <Button size="icon" variant="ghost" asChild aria-label={`Open ${label}`}>
        <a href={url} target="_blank" rel="noreferrer">
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </Button>
    </div>
  );
}
