'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Plus } from 'lucide-react';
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
import { addMilestoneAction, updateProjectAction } from '@/server/actions/crm';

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
            <div className="space-y-1.5">
              <Label htmlFor="ep-hours">Budget hours</Label>
              <Input id="ep-hours" inputMode="decimal" value={form.budgetHours} onChange={(e) => set('budgetHours', e.target.value)} />
              {err('budgetHours')}
            </div>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium">Team</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {staff.map((s) => {
                const isLead = form.leadDevId === s.id;
                const on = isLead || form.memberIds.includes(s.id);
                return (
                  <label key={s.id} className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-primary"
                      checked={on}
                      disabled={isLead}
                      onChange={(e) =>
                        set('memberIds', e.target.checked
                          ? [...form.memberIds, s.id]
                          : form.memberIds.filter((m) => m !== s.id))
                      }
                    />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    {isLead && <span className="text-xs text-muted-foreground">Lead</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>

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

export function AddMilestoneButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [clientVisible, setClientVisible] = useState(true);

  const add = () => {
    startTransition(async () => {
      const res = await addMilestoneAction({ projectId, title: name, dueDate, clientVisible });
      if (!res.ok) {
        toast({ title: 'Could not add milestone', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: 'Milestone added', variant: 'success' });
      setOpen(false);
      setName('');
      setDueDate('');
      setClientVisible(true);
      router.refresh();
    });
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus />
        Add milestone
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add milestone</DialogTitle>
            <DialogDescription>Project progress is the share of milestones completed.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="ms-name">Milestone</Label>
            <Input id="ms-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Design approved" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ms-due">Due date (optional)</Label>
            <Input id="ms-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <Label htmlFor="ms-visible">Show to client</Label>
            <Switch id="ms-visible" checked={clientVisible} onCheckedChange={setClientVisible} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={add} loading={pending} disabled={name.trim().length < 2}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
