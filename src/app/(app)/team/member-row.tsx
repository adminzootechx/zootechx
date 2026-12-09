'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Copy, Eye, EyeOff, KeyRound, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import type { Role } from '@prisma/client';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { TableCell, TableRow } from '@/components/ui/table';
import { StatusBadge } from '@/components/ui/status-badge';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/misc';
import { useToast } from '@/components/ui/toast';
import { cn, initials } from '@/lib/utils';
import { updateTeamMemberAction, removeTeamMemberAction, setTeamMemberPasswordAction } from '@/server/actions/team';
import { ROLE_COPY, ROLE_LABEL } from './new-member';

export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: string | null;
  phone: string | null;
  status: string;
  /** Pre-formatted on the server so both renders print the same string. */
  lastLogin: string;
  grants: number;
}

type StaffRole = Exclude<Role, 'CLIENT' | 'SUB_ADMIN'>;

export function MemberRow({
  member,
  canEdit,
  canRemove,
  assignable,
}: {
  member: Member;
  canEdit: boolean;
  canRemove: boolean;
  /** Staff roles the signed-in person may hand out. */
  assignable: StaffRole[];
}) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [settingPw, setSettingPw] = useState(false);

  return (
    <>
      <TableRow
        data-member-row={member.id}
        onClick={canEdit ? () => setEditing(true) : undefined}
        className={cn(canEdit && 'cursor-pointer')}
      >
        <TableCell data-label="Name">
          <div className="flex items-center gap-2.5">
            <Avatar className="h-7 w-7">
              <AvatarFallback>{initials(member.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{member.name}</p>
              <p className="truncate text-xs text-muted-foreground">{member.email}</p>
            </div>
          </div>
        </TableCell>
        <TableCell data-label="Role">
          <Badge variant={member.role === 'SUPER_ADMIN' ? 'default' : 'secondary'}>
            {ROLE_LABEL[member.role]}
          </Badge>
        </TableCell>
        <TableCell data-label="Department" className="text-muted-foreground">
          {member.department ?? '—'}
        </TableCell>
        <TableCell data-label="Last sign-in" className="text-muted-foreground">
          {member.lastLogin}
        </TableCell>
        <TableCell data-label="Extra grants" className="tabular">
          {member.grants > 0 ? (
            <Badge variant="warning">{member.grants}</Badge>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </TableCell>
        <TableCell data-label="Status">
          <StatusBadge status={member.status} />
        </TableCell>
        <TableCell data-label="Actions" className="text-right">
          {(canEdit || canRemove) && (
            // The row opens Edit on click, so these must not bubble up to it —
            // otherwise Remove would open Edit underneath its own dialog.
            <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
              {canEdit && (
                <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
                  <Pencil />
                  Edit
                </Button>
              )}

              {canRemove && (
                <Button
                  variant="ghost" size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setRemoving(true)}
                >
                  <Trash2 />
                  Remove
                </Button>
              )}
            </div>
          )}
        </TableCell>
      </TableRow>

      {canEdit && (
        <EditDialog
          member={member} assignable={assignable} open={editing} onOpenChange={setEditing}
          onSetPassword={() => { setEditing(false); setSettingPw(true); }}
        />
      )}
      {canRemove && (
        <RemoveDialog member={member} open={removing} onOpenChange={setRemoving} />
      )}
      {canEdit && (
        <PasswordDialog member={member} open={settingPw} onOpenChange={setSettingPw} />
      )}
    </>
  );
}

/** Remove on its own, for portal accounts — which have no editable role. */
export function RemoveMemberButton({ member }: { member: Pick<Member, 'id' | 'name' | 'email'> }) {
  const [removing, setRemoving] = useState(false);
  return (
    <>
      <Button
        variant="ghost" size="sm"
        className="text-destructive hover:text-destructive"
        onClick={() => setRemoving(true)}
      >
        <Trash2 />
        Remove
      </Button>
      <RemoveDialog member={member} open={removing} onOpenChange={setRemoving} />
    </>
  );
}

function EditDialog({
  member, assignable, open, onOpenChange, onSetPassword,
}: {
  member: Member;
  onSetPassword: () => void;
  assignable: StaffRole[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  const initial = {
    name: member.name,
    // A retired role is not offered, so its holder must be given a new one.
    role: (member.role === 'SUB_ADMIN' || member.role === 'CLIENT' ? '' : member.role) as StaffRole,
    department: member.department ?? '',
    phone: member.phone ?? '',
  };
  const [form, setForm] = useState(initial);

  const set = (key: keyof typeof form) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: [] } : e));
  };
  const err = (key: string) => errors[key]?.[0];

  const submit = () => {
    setErrors({});
    startTransition(async () => {
      const res = await updateTeamMemberAction(member.id, {
        name: form.name,
        role: form.role,
        department: form.department || undefined,
        phone: form.phone || undefined,
      });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast({ title: 'Could not save the changes', description: res.error, variant: 'error' });
        return;
      }
      toast({
        title: form.role !== member.role
          ? `${form.name} is now ${ROLE_LABEL[form.role]}`
          : `Saved ${form.name}`,
        description: form.role !== member.role ? 'The new role applies on their next click.' : undefined,
        variant: 'success',
      });
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        // Reopening shows the saved values, not a half-finished earlier edit.
        if (v) { setForm(initial); setErrors({}); }
        onOpenChange(v);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {member.name}</DialogTitle>
          <DialogDescription>
            Signs in as {member.email}. 
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`e-name-${member.id}`}>Full name</Label>
            <Input
              id={`e-name-${member.id}`} value={form.name}
              onChange={(e) => set('name')(e.target.value)}
              aria-invalid={Boolean(err('name'))}
            />
            {err('name') && <p className="text-xs text-destructive">{err('name')}</p>}
          </div>

          <div className="space-y-1.5">
            <Label>Role</Label>
            <Select value={form.role} onValueChange={(v) => set('role')(v)}>
              <SelectTrigger aria-invalid={Boolean(err('role'))}>
                <SelectValue placeholder="Choose a role" />
              </SelectTrigger>
              <SelectContent>
                {assignable.map((r) => (
                  <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {form.role && <p className="text-xs text-muted-foreground">{ROLE_COPY[form.role]}</p>}
            {err('role') && <p className="text-xs text-destructive">{err('role')}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`e-dept-${member.id}`}>Department</Label>
              <Input
                id={`e-dept-${member.id}`} value={form.department}
                onChange={(e) => set('department')(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`e-phone-${member.id}`}>Phone</Label>
              <Input
                id={`e-phone-${member.id}`} value={form.phone}
                onChange={(e) => set('phone')(e.target.value)}
                placeholder="Optional"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">Password</p>
            <p className="text-xs text-muted-foreground">Give them a new password to sign in with.</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onSetPassword}>
            <KeyRound />
            Change password
          </Button>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} loading={pending} disabled={form.name.trim().length < 2 || !form.role}>
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RemoveDialog({
  member, open, onOpenChange,
}: {
  member: Pick<Member, 'id' | 'name' | 'email'>;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const router = useRouter();
  const { undoable } = useToast();

  const remove = () => {
    // The row hides at once; access stops only once the undo window passes.
    const row = document.querySelector<HTMLElement>(`[data-member-row="${member.id}"]`);
    const show = () => { if (row) row.style.display = ''; };
    if (row) row.style.display = 'none';
    onOpenChange(false);
    undoable({
      title: `Removed ${member.name}`,
      run: () => removeTeamMemberAction(member.id),
      onUndo: show,
      onError: show,
      onDone: () => router.refresh(),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {member.name}?</DialogTitle>
          <DialogDescription>
            They lose access on their next click and drop off this list. The leads they own, the
            invoices they raised and their activity history all stay. Adding {member.email} again
            later brings this account back.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="destructive" onClick={remove}>
            Remove {member.name.split(' ')[0]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function makePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

function PasswordDialog({
  member, open, onOpenChange,
}: {
  member: Pick<Member, 'id' | 'name' | 'email'>;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(true);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A fresh suggestion every time it opens.
  useEffect(() => {
    if (open) { setPassword(makePassword()); setShow(true); setSaved(false); setError(null); }
  }, [open]);

  const save = () => {
    setError(null);
    startTransition(async () => {
      const res = await setTeamMemberPasswordAction(member.id, password);
      if (!res.ok) { setError(res.error ?? 'Could not set the password.'); return; }
      setSaved(true);
      toast({ title: `New password set for ${member.name}`, variant: 'success' });
    });
  };

  const copy = async () => {
    await navigator.clipboard.writeText(password);
    toast({ title: 'Password copied', variant: 'success' });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{saved ? 'Password changed' : `New password for ${member.name}`}</DialogTitle>
          <DialogDescription>
            {saved
              ? `Send this to ${member.name.split(' ')[0]} now. It is not stored anywhere it can be shown again.`
              : `${member.email} will be signed out and must use this password from now on.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor={`pw-${member.id}`}>Password</Label>
          <div className="flex gap-1.5">
            <Input
              id={`pw-${member.id}`}
              type={show ? 'text' : 'password'}
              value={password}
              readOnly={saved}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              data-1p-ignore
              data-lpignore="true"
              className="font-mono"
            />
            <Button type="button" variant="outline" size="icon" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide' : 'Show'}>
              {show ? <EyeOff /> : <Eye />}
            </Button>
            {saved ? (
              <Button type="button" variant="outline" size="icon" onClick={copy} aria-label="Copy">
                <Copy />
              </Button>
            ) : (
              <Button type="button" variant="outline" size="icon" onClick={() => setPassword(makePassword())} aria-label="Make a new one">
                <RefreshCw />
              </Button>
            )}
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          {saved ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={save} loading={pending} disabled={password.length < 8}>Set password</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
