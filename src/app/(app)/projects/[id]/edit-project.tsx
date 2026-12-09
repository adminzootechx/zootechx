'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, UserPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { rowFor, useToast } from '@/components/ui/toast';
import {
  setProjectMembersAction, updateProjectAction,
} from '@/server/actions/crm';

/** Sentinel: Radix refuses an empty string as a SelectItem value. */
const NONE = '__none';

const STATUSES = ['PLANNING', 'IN_PROGRESS', 'ON_HOLD', 'QA', 'DELIVERED', 'CLOSED', 'CANCELLED'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

const title = (v: string) =>
  v === 'QA' ? 'QA' : v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ');

interface ProjectValues {
  name: string; description: string; status: string; priority: string;
  leadDevId: string; startDate: string; targetEndDate: string; budgetHours: string;
  memberIds: string[];
}

export function EditProjectButton({
  id, values, staff,
}: {
  id: string;
  values: ProjectValues;
  staff: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(values);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});

  const set = <K extends keyof ProjectValues>(key: K, value: ProjectValues[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const err = (key: string) =>
    errors[key] && <p className="text-xs text-destructive">{errors[key]![0]}</p>;

  const openForm = () => {
    setForm(values);
    setErrors({});
    setOpen(true);
  };

  const save = () => {
    startTransition(async () => {
      const res = await updateProjectAction(id, form);
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast({ title: 'Could not save', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: 'Project saved', variant: 'success' });
      setOpen(false);
      router.refresh();
    });
  };

  const choice = (key: 'status' | 'priority', label: string, options: string[]) => (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Select value={form[key]} onValueChange={(v) => set(key, v)}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map((o) => <SelectItem key={o} value={o}>{title(o)}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <Button variant="outline" size="sm" onClick={openForm}>
        <Pencil />
        Edit project
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Edit project</DialogTitle>
            <DialogDescription>
              Developers only see the projects they are on the team of.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor="ep-name">Project name</Label>
            <Input id="ep-name" value={form.name} onChange={(e) => set('name', e.target.value)} />
            {err('name')}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {choice('status', 'Status', STATUSES)}
            {choice('priority', 'Priority', PRIORITIES)}
            <div className="space-y-1.5">
              <Label htmlFor="ep-start">Start date</Label>
              <Input id="ep-start" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
              {err('startDate')}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ep-end">Target delivery</Label>
              <Input id="ep-end" type="date" value={form.targetEndDate} onChange={(e) => set('targetEndDate', e.target.value)} />
              {err('targetEndDate')}
            </div>
            <div className="space-y-1.5">
              <Label>Lead developer</Label>
              <Select
                value={form.leadDevId || NONE}
                onValueChange={(v) => set('leadDevId', v === NONE ? '' : v)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not assigned</SelectItem>
                  {staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>


          <div className="space-y-1.5">
            <Label htmlFor="ep-desc">Description</Label>
            <Textarea id="ep-desc" value={form.description} onChange={(e) => set('description', e.target.value)} />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} loading={pending} disabled={form.name.trim().length < 2}>
              Save changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Add or remove people on the Team card itself. The lead developer is set in
 * Edit project and cannot be removed here.
 */
export function TeamControls({
  projectId, leadId, memberIds, staff, mode,
}: {
  projectId: string;
  leadId: string | null;
  memberIds: string[];
  staff: Array<{ id: string; name: string }>;
  mode: 'add' | { remove: string; name: string };
}) {
  const router = useRouter();
  const { toast, undoable } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const available = staff.filter((s) => !memberIds.includes(s.id) && s.id !== leadId);

  const save = (next: string[], done: string) => {
    startTransition(async () => {
      const res = await setProjectMembersAction(projectId, next);
      if (!res.ok) {
        toast({ title: 'Could not update the team', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: done, variant: 'success' });
      setOpen(false);
      router.refresh();
    });
  };

  if (mode !== 'add') {
    return (
      <Button
        variant="ghost" size="icon" className="h-7 w-7" aria-label={`Remove ${mode.name}`}
        disabled={pending}
        onClick={(e) => {
          const row = rowFor(e.currentTarget);
          row.hide();
          undoable({
            title: `${mode.name} removed from the team`,
            run: () => setProjectMembersAction(projectId, memberIds.filter((m) => m !== mode.remove)),
            onUndo: row.show,
            onError: row.show,
            onDone: () => router.refresh(),
          });
        }}
      >
        <X className="h-4 w-4" />
      </Button>
    );
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => { setPicked([]); setOpen(true); }}>
        <UserPlus />
        Add member
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add team members</DialogTitle>
            <DialogDescription>Pick everyone who works on this project.</DialogDescription>
          </DialogHeader>
          {available.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Everyone is already on this project.</p>
          ) : (
            <div className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
              {available.map((s) => (
                <label key={s.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm hover:bg-muted/40">
                  <input
                    type="checkbox" className="h-4 w-4 accent-primary"
                    checked={picked.includes(s.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))}
                  />
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                </label>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              loading={pending} disabled={picked.length === 0}
              onClick={() => save([...memberIds, ...picked], picked.length === 1 ? 'Member added' : `${picked.length} members added`)}
            >
              Add {picked.length > 1 ? `${picked.length} people` : ''}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
