'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  Copy, Eye, EyeOff, ExternalLink, KeyRound, Lock, Pencil, Trash2, Users,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/misc';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { ROLE_LABELS } from '@/lib/rbac';
import {
  revealSecretAction, logCredentialCopyAction, enterSudoModeAction, setCredentialAccessAction,
  deleteCredentialAction,
} from '@/server/actions/vault';
import { CredentialDialog } from './new-credential';

interface CredentialRow {
  id: string; name: string;
  category: string; environment: string;
  username: string | null; url: string | null;
  sensitivity: 'STANDARD' | 'CRITICAL';
  expiresAt: string | null;
  canReveal: boolean;
  grantedUserIds: string[];
}

interface StaffMember {
  id: string; name: string; role: import('@prisma/client').Role;
}

export function VaultList({
  credentials,
  staff,
  canManage,
  canEdit,
  canDelete,
  email,
}: {
  credentials: CredentialRow[];
  staff: StaffMember[];
  canManage: boolean;
  canEdit: boolean;
  canDelete: boolean;
  email: string;
}) {
  const router = useRouter();
  const { toast, undoable } = useToast();
  const [pending, startTransition] = useTransition();

  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [sudoOpen, setSudoOpen] = useState(false);
  const [sudoPassword, setSudoPassword] = useState('');
  const [sudoError, setSudoError] = useState<string | null>(null);
  const [pendingReveal, setPendingReveal] = useState<string | null>(null);
  const [accessFor, setAccessFor] = useState<string | null>(null);
  const accessRow = credentials.find((c) => c.id === accessFor);
  const [editFor, setEditFor] = useState<string | null>(null);
  const editRow = credentials.find((c) => c.id === editFor);
  const [removeFor, setRemoveFor] = useState<string | null>(null);
  const removeRow = credentials.find((c) => c.id === removeFor);

  // Removed but still inside the undo window.
  const [gone, setGone] = useState<Set<string>>(new Set());
  const remove = (id: string) => {
    setRemoveFor(null);
    setGone((g) => new Set(g).add(id));
    const back = () => setGone((g) => { const n = new Set(g); n.delete(id); return n; });
    undoable({
      title: 'Credential removed',
      run: () => deleteCredentialAction(id),
      onUndo: back,
      onError: back,
      onDone: () => router.refresh(),
    });
  };

  const setAccess = (credentialId: string, userId: string, allowed: boolean) => {
    startTransition(async () => {
      const res = await setCredentialAccessAction(credentialId, userId, allowed);
      if (!res.ok) {
        toast({ title: 'Could not change access', description: res.error, variant: 'error' });
        return;
      }
      router.refresh();
    });
  };

  const reveal = (id: string) => {
    if (revealed[id]) {
      setRevealed((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }

    startTransition(async () => {
      const res = await revealSecretAction(id);

      if (!res.ok) {
        if (res.fieldErrors?.sudo) {
          // CRITICAL secret and no active sudo window — prompt for the password.
          setPendingReveal(id);
          setSudoOpen(true);
          return;
        }
        toast({ title: 'Cannot reveal', description: res.error, variant: 'error' });
        return;
      }

      setRevealed((prev) => ({ ...prev, [id]: res.data!.secret }));
    });
  };

  const confirmSudo = () => {
    setSudoError(null);
    startTransition(async () => {
      const res = await enterSudoModeAction({ password: sudoPassword });
      if (!res.ok) {
        setSudoError(res.error ?? 'Could not verify your password.');
        return;
      }
      setSudoOpen(false);
      setSudoPassword('');
      toast({ title: 'Sudo mode active for 10 minutes', variant: 'success' });
      router.refresh();

      if (pendingReveal) {
        const id = pendingReveal;
        setPendingReveal(null);
        const again = await revealSecretAction(id);
        if (again.ok) setRevealed((prev) => ({ ...prev, [id]: again.data!.secret }));
      }
    });
  };

  const copy = async (id: string, name: string) => {
    const secret = revealed[id];
    if (!secret) {
      toast({ title: 'Reveal the secret before copying', variant: 'warning' });
      return;
    }
    await navigator.clipboard.writeText(secret);
    await logCredentialCopyAction(id);
    toast({ title: `${name} copied`, description: 'This copy has been logged.', variant: 'success' });
  };

  return (
    <>
      <div className="grid gap-3 md:grid-cols-2">
        {credentials.filter((c) => !gone.has(c.id)).map((c) => {
          const isRevealed = Boolean(revealed[c.id]);
          const expired = c.expiresAt && new Date(c.expiresAt) < new Date();

          return (
            <Card key={c.id}>
              <CardContent className="p-4">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div className="mt-0.5 shrink-0 rounded-md bg-primary/10 p-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{c.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {c.category.replace(/_/g, ' ')} · {c.environment}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {c.sensitivity === 'CRITICAL' && (
                      <Badge variant="destructive">
                        <Lock className="mr-1 h-2.5 w-2.5" />
                        Critical
                      </Badge>
                    )}
                    {expired && <Badge variant="warning">Expired</Badge>}
                  </div>
                </div>

                {c.username && (
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">Username</span>
                    <span className="font-mono">{c.username}</span>
                  </div>
                )}

                <div className="mb-3 rounded-md border bg-muted/40 p-2">
                  <code className="block break-all font-mono text-xs">
                    {isRevealed ? revealed[c.id] : '••••••••••••••••••••'}
                  </code>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => reveal(c.id)}
                    disabled={!c.canReveal || pending}
                  >
                    {isRevealed ? <EyeOff /> : <Eye />}
                    {isRevealed ? 'Hide' : 'Reveal'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => copy(c.id, c.name)}
                    disabled={!isRevealed}
                  >
                    <Copy />
                    Copy
                  </Button>
                  {c.url && (
                    <Button size="sm" variant="ghost" asChild>
                      <a href={c.url} target="_blank" rel="noreferrer">
                        <ExternalLink />
                      </a>
                    </Button>
                  )}
                  {canManage && (
                    <Button size="sm" variant="ghost" onClick={() => setAccessFor(c.id)}>
                      <Users />
                      Access{c.grantedUserIds.length ? ` (${c.grantedUserIds.length})` : ''}
                    </Button>
                  )}
                  {canEdit && (
                    <Button size="sm" variant="ghost" onClick={() => setEditFor(c.id)}>
                      <Pencil />
                      Edit
                    </Button>
                  )}
                  {canDelete && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setRemoveFor(c.id)}
                    >
                      <Trash2 />
                      Remove
                    </Button>
                  )}
                </div>

                {!c.canReveal && (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    You cannot view this secret. Ask a Super Admin for access.
                  </p>
                )}

              </CardContent>
            </Card>
          );
        })}
      </div>

      <CredentialDialog
        open={Boolean(editRow)}
        onOpenChange={(open) => !open && setEditFor(null)}
        credential={editRow}
      />

      <Dialog open={Boolean(removeRow)} onOpenChange={(open) => !open && setRemoveFor(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove {removeRow?.name}?</DialogTitle>
            <DialogDescription>
              Nobody will be able to view or copy it any more.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveFor(null)}>Cancel</Button>
            <Button
              variant="destructive"
              loading={pending}
              onClick={() => removeRow && remove(removeRow.id)}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(accessRow)} onOpenChange={(open) => !open && setAccessFor(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Who can view this secret</DialogTitle>
            <DialogDescription>
              {accessRow?.name}. Admins can always view it. Switch on anyone else who needs it.
            </DialogDescription>
          </DialogHeader>

          {staff.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              There are no other active staff.
            </p>
          ) : (
            <div className="space-y-2">
              {staff.map((person) => (
                <div key={person.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{person.name}</p>
                    <p className="text-xs text-muted-foreground">{ROLE_LABELS[person.role]}</p>
                  </div>
                  <Switch
                    aria-label={`Allow ${person.name}`}
                    checked={Boolean(accessRow?.grantedUserIds.includes(person.id))}
                    disabled={pending}
                    onCheckedChange={(on) => accessRow && setAccess(accessRow.id, person.id, on)}
                  />
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={sudoOpen} onOpenChange={setSudoOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4" />
              Confirm your password
            </DialogTitle>
            <DialogDescription>
              This is a production secret. Re-enter your password to unlock critical reveals for
              the next 10 minutes.
            </DialogDescription>
          </DialogHeader>

          {sudoError && (
            <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive">
              {sudoError}
            </p>
          )}

          <form
            className="grid grid-cols-1 gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (sudoPassword && !pending) confirmSudo();
            }}
          >
            {/* Gives the password manager somewhere to put the saved email.
                Without it, it picks the search box on the page behind. */}
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={email}
              readOnly
              tabIndex={-1}
              aria-hidden
              className="sr-only"
            />
            <div className="space-y-1.5">
              <Label htmlFor="sudo-pw">Password</Label>
              <Input
                id="sudo-pw"
                type="password"
                autoComplete="current-password"
                value={sudoPassword}
                onChange={(e) => setSudoPassword(e.target.value)}
                autoFocus
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSudoOpen(false)}>Cancel</Button>
              <Button type="submit" loading={pending} disabled={!sudoPassword}>
                Unlock
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
