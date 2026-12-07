'use client';

import { useDeferredValue, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { SectionView } from '@/components/sow/section-view';
import { parseSowText } from '@/lib/sow/parse';
import { updateSowAction } from '@/server/actions/sow';

export function EditForm({
  sowId, initial, hasActiveLink,
}: {
  sowId: string;
  initial: { title: string; value: string; currency: 'INR' | 'USD'; text: string };
  hasActiveLink: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState(initial);

  // The same parser the server uses, so the preview is what will be saved.
  const text = useDeferredValue(form.text);
  const sections = useMemo(() => parseSowText(text).sections, [text]);

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateSowAction(sowId, form);
      if (!res.ok) {
        toast({ title: 'Could not save', description: res.error, variant: 'error' });
        return;
      }
      toast({
        title: res.data!.changed ? 'Proposal updated' : 'Nothing was changed',
        description: res.data!.linksCancelled
          ? 'The old signing link no longer works. Send the proposal again.'
          : undefined,
        variant: 'success',
      });
      router.push(`/sows/${sowId}`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={save} className="space-y-4">
      {hasActiveLink && (
        <div className="flex gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            This proposal has an active signing link. Saving a change cancels it, and the proposal
            has to be sent again.
          </p>
        </div>
      )}

      <Card>
        <CardContent className="grid gap-3 p-4 sm:grid-cols-[1fr_180px_110px]">
          <div className="space-y-1.5">
            <Label htmlFor="e-title">Title</Label>
            <Input
              id="e-title" value={form.title} maxLength={200} required
              onChange={(e) => set({ title: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-value">Value</Label>
            <Input
              id="e-value" value={form.value} inputMode="decimal" required className="tabular"
              onChange={(e) => set({ value: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Currency</Label>
            <Select value={form.currency} onValueChange={(v) => set({ currency: v as 'INR' | 'USD' })}>
              <SelectTrigger aria-label="Currency"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="INR">INR</SelectItem>
                <SelectItem value="USD">USD</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              <Label htmlFor="e-text" className="text-base">Proposal text</Label>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <textarea
              id="e-text"
              value={form.text}
              onChange={(e) => set({ text: e.target.value })}
              rows={28}
              className="w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              Number each heading, like “1. Introduction”. Tables pasted with | or tabs are shown
              as tables.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Preview</CardTitle>
          </CardHeader>
          <CardContent className="max-h-[640px] overflow-y-auto scrollbar-thin pt-0">
            {sections.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No sections found yet.</p>
            ) : (
              sections.map((section, i) => <SectionView key={i} section={section} />)
            )}
          </CardContent>
        </Card>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" asChild>
          <Link href={`/sows/${sowId}`}>Cancel</Link>
        </Button>
        <Button type="submit" loading={pending}>Save changes</Button>
      </div>
    </form>
  );
}
