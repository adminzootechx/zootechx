'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import {
  createTodoAction, deleteTodoAction, setTodoDoneAction, updateTodoAction,
} from '@/server/actions/todo';
import type { Person, TodoItem } from './types';

const SELF = '__self__';

/**
 * Add a to-do, or open one to change it. Shared by the list and the calendar,
 * so both write through exactly the same checks.
 */
export function TodoDialog({
  team, item, defaultDay, people, meId, requireDay, open, onOpenChange,
}: {
  team: string;
  /** Present when editing; absent when adding. */
  item?: TodoItem;
  defaultDay?: string;
  /** Who an admin may assign to. Empty for everyone else. */
  people: Person[];
  meId: string;
  requireDay: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const router = useRouter();
  const { toast, undoable } = useToast();
  const [pending, startTransition] = useTransition();

  const canManage = people.length > 0;
  const readOnly = Boolean(item && !item.canRewrite);

  const initial = () => ({
    title: item?.title ?? '',
    day: item?.day ?? defaultDay ?? '',
    assigneeId: item?.assignee?.id ?? SELF,
  });
  const [form, setForm] = useState(initial);

  const run = (work: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    startTransition(async () => {
      const res = await work();
      if (!res.ok) {
        toast({ title: 'That did not save', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: done, variant: 'success' });
      onOpenChange(false);
      router.refresh();
    });

  const save = () => {
    const payload = {
      title: form.title,
      day: form.day,
      assigneeId: canManage && form.assigneeId !== SELF ? form.assigneeId : undefined,
    };
    if (item) run(() => updateTodoAction(item.id, payload), 'Saved');
    else run(() => createTodoAction(team, payload), 'Added to the list');
  };

  const missingDay = requireDay && !form.day;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (v) setForm(initial());
        onOpenChange(v);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? (readOnly ? 'To-do' : 'Edit to-do') : 'Add a to-do'}</DialogTitle>
          <DialogDescription>
            {readOnly
              ? `${item!.addedBy ?? 'An admin'} put this on your list, so you can tick it off but not change it.`
              : canManage
                ? 'Put it on your own list, or on someone else’s.'
                : 'Only you and the admins can see your list.'}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-3"
          onSubmit={(e) => { e.preventDefault(); if (!readOnly && form.title.trim() && !missingDay) save(); }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="todo-title">Task</Label>
            <Input
              id="todo-title"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Call Rohit about the revised quote"
              disabled={readOnly}
              autoFocus
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="todo-day">{requireDay ? 'Date' : 'Due date'}</Label>
              <Input
                id="todo-day"
                type="date"
                value={form.day}
                onChange={(e) => setForm((f) => ({ ...f, day: e.target.value }))}
                disabled={readOnly}
                aria-invalid={missingDay}
              />
              {!requireDay && !readOnly && (
                <p className="text-xs text-muted-foreground">Optional</p>
              )}
            </div>

            {canManage && (
              <div className="space-y-1.5">
                <Label>Whose list</Label>
                <Select
                  value={form.assigneeId}
                  onValueChange={(v) => setForm((f) => ({ ...f, assigneeId: v }))}
                  disabled={readOnly}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SELF}>Mine</SelectItem>
                    {people.filter((p) => p.id !== meId).map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* Enter in the title field submits, so the button must be a real submit. */}
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex gap-2">
            {item && item.canRewrite && (
              <Button
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => {
                  onOpenChange(false);
                  undoable({
                    title: 'To-do deleted',
                    run: () => deleteTodoAction(item.id),
                    onDone: () => router.refresh(),
                  });
                }}
                disabled={pending}
              >
                <Trash2 />
                Delete
              </Button>
            )}
            {item && (
              <Button
                variant="outline"
                onClick={() => run(() => setTodoDoneAction(item.id, !item.done), item.done ? 'Reopened' : 'Done')}
                disabled={pending}
              >
                {item.done ? 'Mark not done' : 'Mark done'}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {readOnly ? 'Close' : 'Cancel'}
            </Button>
            {!readOnly && (
              <Button onClick={save} loading={pending} disabled={!form.title.trim() || missingDay}>
                {item ? 'Save' : 'Add'}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
