'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Check, Copy, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CurrencyPicker } from '@/components/ui/currency-picker';
import { useToast } from '@/components/ui/toast';
import { shareSowAction, revokeSowLinksAction, reviewSowAction } from '@/server/actions/sow';
import { Textarea } from '@/components/ui/input';

export function SowActions({
  sowId, status, clientEmail, hasActiveLink, permissions,
}: {
  sowId: string;
  status: string;
  /** Null when the proposal is addressed to a lead with no email on file. */
  clientEmail: string | null;
  hasActiveLink: boolean;
  permissions: { canSend: boolean; canUpdate: boolean };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [shareOpen, setShareOpen] = useState(false);
  const [email, setEmail] = useState(clientEmail ?? '');
  const [expiryDays, setExpiryDays] = useState('30');
  const [generated, setGenerated] = useState<string | null>(null);

  const signed = status === 'SIGNED';

  const share = () => {
    startTransition(async () => {
      const res = await shareSowAction(sowId, {
        email: email || undefined,
        expiryDays: Number(expiryDays) || 30,
      });
      if (!res.ok) {
        toast({ title: 'Could not share', description: res.error, variant: 'error' });
        return;
      }
      setGenerated(res.data!.url);

      if (res.data!.emailed) {
        toast({ title: `Signing link sent to ${email}`, variant: 'success' });
      } else if (email) {
        // The link exists and works; the email is what failed. Say which, and
        // leave the URL on screen so it can be sent another way right now.
        toast({
          title: 'Link created — but the email did not go out',
          description: `${res.data!.emailError} Copy the link below and send it yourself.`,
          variant: 'error',
        });
      } else {
        toast({
          title: 'Signing link created',
          description: 'No address was given, so copy the link below.',
          variant: 'success',
        });
      }

      router.refresh();
    });
  };

  const revoke = () => {
    startTransition(async () => {
      const res = await revokeSowLinksAction(sowId);
      if (!res.ok) {
        toast({ title: 'Could not revoke', description: res.error, variant: 'error' });
        return;
      }
      toast({
        title: `${res.data!.revoked} link(s) revoked`,
        description: 'Anyone with the old link now sees a revoked notice.',
        variant: 'success',
      });
      router.refresh();
    });
  };

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      {permissions.canSend && !signed && (
        <Button onClick={() => { setGenerated(null); setShareOpen(true); }}>
          <Send />
          {hasActiveLink ? 'Resend link' : 'Send for signature'}
        </Button>
      )}

      {permissions.canUpdate && hasActiveLink && !signed && (
        <Button variant="outline" onClick={revoke} loading={pending}>
          <Ban />
          Revoke links
        </Button>
      )}

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send for signature</DialogTitle>
            <DialogDescription>
              Creates a tokenised link with an expiry. The client can review and sign without an
              account.
            </DialogDescription>
          </DialogHeader>

          {generated ? (
            <div className="space-y-2">
              <Label>Signing link</Label>
              <div className="flex items-center gap-2 rounded-lg border p-2.5">
                <p className="min-w-0 flex-1 truncate text-sm">{generated}</p>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => {
                    navigator.clipboard.writeText(generated);
                    toast({ title: 'Link copied', variant: 'success' });
                  }}
                  aria-label="Copy link"
                >
                  <Copy className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="s-email">Send to</Label>
                <Input
                  id="s-email" type="email" value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="client@company.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-expiry">Link expires after (days)</Label>
                <Input
                  id="s-expiry" type="number" min="1" max="365"
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(e.target.value)}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setShareOpen(false)}>
              {generated ? 'Done' : 'Cancel'}
            </Button>
            {!generated && (
              <Button onClick={share} loading={pending}>
                <Send />
                Create &amp; send
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/**
 * Where a scope of work stands with the admin. The admin accepts or rejects it
 * here; the person who wrote it sees the outcome.
 */
export function ReviewBanner({
  sowId, review, note, author, canReview, price,
}: {
  sowId: string;
  review: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  note: string | null;
  author: string | null;
  canReview: boolean;
  /** The value and currency stored now, offered when accepting. */
  price: { value: string; currency: string };
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [accepting, setAccepting] = useState(false);
  const [priceForm, setPriceForm] = useState(price);

  const decide = (decision: 'ACCEPT' | 'REJECT') => {
    startTransition(async () => {
      const res = await reviewSowAction(
        sowId, decision,
        decision === 'REJECT' ? reason : undefined,
        decision === 'ACCEPT' ? priceForm : undefined,
      );
      if (!res.ok) {
        toast({ title: 'Could not save the decision', description: res.error, variant: 'error' });
        return;
      }
      toast({
        title: decision === 'ACCEPT' ? 'Accepted — you can now send it to the client' : 'Rejected',
        variant: 'success',
      });
      setRejecting(false);
      setAccepting(false);
      router.refresh();
    });
  };

  const tone = review === 'PENDING'
    ? 'border-warning/40 bg-warning/5'
    : review === 'ACCEPTED' ? 'border-success/40 bg-success/5' : 'border-destructive/40 bg-destructive/5';

  return (
    <div className={`mb-5 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${tone}`}>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">
          {review === 'PENDING' && `Waiting for the admin's review${author ? ` · written by ${author}` : ''}`}
          {review === 'ACCEPTED' && 'Accepted by the admin'}
          {review === 'REJECTED' && 'Rejected by the admin'}
        </p>
        {note && <p className="mt-0.5 break-words text-muted-foreground">{note}</p>}
        {review === 'PENDING' && canReview && (
          <p className="mt-0.5 text-muted-foreground">Edit it if needed, then accept or reject it.</p>
        )}
      </div>
      {review === 'PENDING' && canReview && (
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" onClick={() => setRejecting(true)} disabled={pending}>
            <X />
            Reject
          </Button>
          <Button onClick={() => { setPriceForm(price); setAccepting(true); }} disabled={pending}>
            <Check />
            Accept
          </Button>
        </div>
      )}

      <Dialog open={accepting} onOpenChange={setAccepting}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Accept this scope of work</DialogTitle>
            <DialogDescription>Set the price the client will see. You can change it later under Edit.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
            <div className="space-y-1.5">
              <Label htmlFor="sow-value">Value</Label>
              <Input
                id="sow-value" inputMode="decimal" className="tabular" value={priceForm.value}
                onChange={(e) => setPriceForm((p) => ({ ...p, value: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Currency</Label>
              <CurrencyPicker value={priceForm.currency} onChange={(v) => setPriceForm((p) => ({ ...p, currency: v }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccepting(false)}>Cancel</Button>
            <Button onClick={() => decide('ACCEPT')} loading={pending} disabled={!priceForm.value.trim()}>
              <Check />
              Accept
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejecting} onOpenChange={setRejecting}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reject this scope of work?</DialogTitle>
            <DialogDescription>The person who wrote it sees your reason.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="sow-reject">Reason</Label>
            <Textarea id="sow-reject" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(false)}>Cancel</Button>
            <Button variant="destructive" onClick={() => decide('REJECT')} loading={pending} disabled={reason.trim().length < 2}>
              Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
