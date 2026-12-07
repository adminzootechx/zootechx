'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { createCredentialAction, updateCredentialAction } from '@/server/actions/vault';

export interface EditableCredential {
  id: string; name: string; category: string; environment: string;
  username: string | null; url: string | null; sensitivity: 'STANDARD' | 'CRITICAL';
}

const EMPTY = {
  name: '', description: '', category: 'api_key',
  environment: 'production', username: '', url: '',
  secret: '', sensitivity: 'STANDARD',
};

export function NewCredentialDialog() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        Add credential
      </Button>
      <CredentialDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Add a credential, or edit one when `credential` is given. */
export function CredentialDialog({
  open,
  onOpenChange,
  credential,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  credential?: EditableCredential;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const editing = Boolean(credential);
  const [form, setForm] = useState(EMPTY);

  // Start from the record being edited, or a blank form, each time it opens.
  useEffect(() => {
    if (!open) return;
    setForm(credential
      ? {
          ...EMPTY,
          name: credential.name, category: credential.category,
          environment: credential.environment, username: credential.username ?? '',
          url: credential.url ?? '', sensitivity: credential.sensitivity,
        }
      : EMPTY);
  }, [open, credential]);

  const set = (key: keyof typeof form) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  const submit = () => {
    startTransition(async () => {
      const res = credential
        ? await updateCredentialAction(credential.id, form)
        : await createCredentialAction(form);
      if (!res.ok) {
        toast({ title: 'Could not save', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: credential ? 'Credential updated' : 'Credential encrypted and stored', variant: 'success' });
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit credential' : 'Add credential'}</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="c-name">Name</Label>
              <Input
                id="c-name" value={form.name}
                onChange={(e) => set('name')(e.target.value)}
                placeholder="Razorpay — Production"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select value={form.category} onValueChange={set('category')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="api_key">API key</SelectItem>
                    <SelectItem value="payment_gateway">Payment gateway</SelectItem>
                    <SelectItem value="database">Database</SelectItem>
                    <SelectItem value="email">Email</SelectItem>
                    <SelectItem value="storage">Storage</SelectItem>
                    <SelectItem value="marketing">Marketing</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Environment</Label>
                <Select value={form.environment} onValueChange={set('environment')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="production">Production</SelectItem>
                    <SelectItem value="staging">Staging</SelectItem>
                    <SelectItem value="development">Development</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="c-secret">{editing ? 'New secret (optional)' : 'Secret'}</Label>
              <Textarea
                id="c-secret" value={form.secret}
                onChange={(e) => set('secret')(e.target.value)}
                placeholder={editing ? 'Leave blank to keep the current secret' : 'Paste the key or connection string'}
                className="font-mono text-xs"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="c-user">Username (optional)</Label>
                <Input id="c-user" value={form.username} onChange={(e) => set('username')(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Sensitivity</Label>
                <Select value={form.sensitivity} onValueChange={set('sensitivity')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="STANDARD">Standard</SelectItem>
                    <SelectItem value="CRITICAL">Critical — requires re-auth</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="c-url">Dashboard URL (optional)</Label>
              <Input
                id="c-url" value={form.url}
                onChange={(e) => set('url')(e.target.value)}
                placeholder="https://dashboard.example.com"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={submit} loading={pending} disabled={!form.name || (!editing && !form.secret)}>
              {editing ? 'Save changes' : 'Encrypt & save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}
