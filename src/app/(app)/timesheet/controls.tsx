'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Plus, Trash2 } from 'lucide-react';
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
import { addTimesheetEntryAction, deleteTimesheetEntryAction } from '@/server/actions/timesheet';

const NONE = '__none__';
const EVERYONE = '__all__';
const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function AddEntry({
  today, projects,
}: {
  today: string;
  projects: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const blank = { date: today, startHour: '10', hours: '1', projectId: NONE, description: '' };
  const [form, setForm] = useState(blank);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = () => {
    startTransition(async () => {
      const res = await addTimesheetEntryAction({
        ...form,
        projectId: form.projectId === NONE ? undefined : form.projectId,
      });
      if (!res.ok) {
        toast({ title: 'Could not log it', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: 'Time logged', variant: 'success' });
      setOpen(false);
      setForm(blank);
      router.refresh();
    });
  };

  return (
    <>
      <Button onClick={() => { setForm(blank); setOpen(true); }}><Plus />Log hours</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log hours</DialogTitle>
            <DialogDescription>What you worked on, when, and for how long.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ts-date">Date</Label>
                <Input id="ts-date" type="date" max={today} value={form.date} onChange={(e) => set('date')(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>From</Label>
                <Select value={form.startHour} onValueChange={set('startHour')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {HOURS.map((h) => (
                      <SelectItem key={h} value={String(h)}>{String(h).padStart(2, '0')}:00</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ts-hours">Hours</Label>
                <Input
                  id="ts-hours" type="number" min={0.25} max={12} step={0.25}
                  value={form.hours} onChange={(e) => set('hours')(e.target.value)} className="tabular"
                />
              </div>
            </div>
            {projects.length > 0 && (
              <div className="space-y-1.5">
                <Label>Project</Label>
                <Select value={form.projectId} onValueChange={set('projectId')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>No project</SelectItem>
                    {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="ts-desc">What you worked on</Label>
              <Textarea id="ts-desc" value={form.description} onChange={(e) => set('description')(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} loading={pending} disabled={form.description.trim().length < 2}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DeleteEntry({ id }: { id: string }) {
  const router = useRouter();
  const { undoable } = useToast();
  return (
    <Button
      variant="ghost" size="icon" aria-label="Remove entry"
      className="h-7 w-7 text-muted-foreground hover:text-destructive"
      onClick={(e) => {
        const row = rowFor(e.currentTarget);
        row.hide();
        undoable({
          title: 'Entry removed',
          run: () => deleteTimesheetEntryAction(id),
          onUndo: row.show,
          onError: row.show,
          onDone: () => router.refresh(),
        });
      }}
    >
      <Trash2 className="h-3.5 w-3.5" />
    </Button>
  );
}

export function TimesheetPersonFilter({
  people, week, day, person,
}: {
  people: Array<{ id: string; name: string }>;
  week: string;
  day?: string;
  person?: string;
}) {
  const router = useRouter();
  return (
    <Select
      value={person ?? EVERYONE}
      onValueChange={(v) => router.replace(`/timesheet?week=${week}${day ? `&day=${day}` : ''}${v === EVERYONE ? '' : `&person=${v}`}`, { scroll: false })}
    >
      <SelectTrigger className="sm:w-52" aria-label="Show whose timesheet"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={EVERYONE}>Everyone</SelectItem>
        {people.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

interface CsvRow { date: string; person: string; start: string; end: string; hours: string; project: string; work: string }

/** Downloads the week shown, exactly as the viewer sees it, for Excel. */
export function ExportCsv({ rows, filename }: { rows: CsvRow[]; filename: string }) {
  const download = () => {
    // Quote every cell; a leading = + - @ would be read by Excel as a formula.
    const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    const lines = [
      ['Date', 'Person', 'Start', 'End', 'Hours', 'Project', 'Work done'],
      ...rows.map((r) => [r.date, r.person, r.start, r.end, r.hours, r.project, r.work]),
    ].map((line) => line.map(cell).join(','));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Button variant="outline" size="sm" onClick={download} disabled={rows.length === 0}>
      <Download />
      Export to Excel
    </Button>
  );
}
