'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/misc';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { GST_STATE_CODES } from '@/lib/billing/gst';
import { updateClientAction } from '@/server/actions/crm';

interface ClientValues {
  name: string; legalName: string; email: string; phone: string; website: string;
  addressLine1: string; addressLine2: string; city: string; stateCode: string;
  postalCode: string; country: string; gstin: string; pan: string;
  currency: string; paymentTermDays: string; applyTds: boolean; notes: string;
}

type TextKey = Exclude<keyof ClientValues, 'applyTds' | 'currency'>;

export function EditClientButton({ id, values }: { id: string; values: ClientValues }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(values);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});

  const set = <K extends keyof ClientValues>(key: K, value: ClientValues[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const openForm = () => {
    setForm(values);
    setErrors({});
    setOpen(true);
  };

  const save = () => {
    startTransition(async () => {
      const res = await updateClientAction(id, form);
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast({ title: 'Could not save', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: 'Client details saved', variant: 'success' });
      setOpen(false);
      router.refresh();
    });
  };

  const field = (key: TextKey, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`ec-${key}`}>{label}</Label>
      <Input
        id={`ec-${key}`}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={Boolean(errors[key])}
        {...props}
      />
      {errors[key] && <p className="text-xs text-destructive">{errors[key]![0]}</p>}
    </div>
  );

  return (
    <>
      <Button variant="outline" onClick={openForm}>
        <Pencil />
        Edit details
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit client</DialogTitle>
            <DialogDescription>
              Changes apply to new invoices. Invoices already created keep the details they were
              created with.
            </DialogDescription>
          </DialogHeader>

          <Section title="Contact">
            {field('name', 'Client name')}
            {field('legalName', 'Legal name')}
            {field('email', 'Email', { type: 'email' })}
            {field('phone', 'Phone')}
            {field('website', 'Website', { placeholder: 'https://example.com' })}
          </Section>

          <Section title="Address">
            {field('addressLine1', 'Address line 1')}
            {field('addressLine2', 'Address line 2')}
            {field('city', 'City')}
            {field('postalCode', 'PIN / postal code')}
            {field('country', 'Country')}
            <div className="space-y-1.5">
              <Label>State (place of supply)</Label>
              <Select
                value={form.stateCode || 'none'}
                onValueChange={(v) => set('stateCode', v === 'none' ? '' : v)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Not set</SelectItem>
                  {Object.entries(GST_STATE_CODES).map(([code, name]) => (
                    <SelectItem key={code} value={code}>{code} · {name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </Section>

          <Section title="Billing">
            {field('gstin', 'GSTIN', { maxLength: 15, className: 'uppercase' })}
            {field('pan', 'PAN', { maxLength: 10, className: 'uppercase' })}
            <div className="space-y-1.5">
              <Label>Currency</Label>
              <Select value={form.currency} onValueChange={(v) => set('currency', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="INR">INR</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                  {/* Keep a currency set elsewhere selectable, so saving does not change it. */}
                  {form.currency !== 'INR' && form.currency !== 'USD' && (
                    <SelectItem value={form.currency}>{form.currency}</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            {field('paymentTermDays', 'Payment terms (days)', { inputMode: 'numeric' })}
            <div className="flex items-center justify-between rounded-lg border p-3 sm:col-span-2">
              <Label htmlFor="ec-tds">Client deducts TDS</Label>
              <Switch id="ec-tds" checked={form.applyTds} onCheckedChange={(v) => set('applyTds', v)} />
            </div>
          </Section>

          <div className="space-y-1.5">
            <Label htmlFor="ec-notes">Notes</Label>
            <Textarea id="ec-notes" value={form.notes} onChange={(e) => set('notes', e.target.value)} />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} loading={pending} disabled={!form.name.trim() || !form.email.trim()}>
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
