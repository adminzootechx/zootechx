'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarCheck, Copy, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import {
  CHANNELS, CHANNEL_KEYS, STAGES, STAGE_KEYS, defaultTitle, formatsFor, type Channel, type Stage,
} from '@/lib/content';
import { cn } from '@/lib/utils';
import {
  createTodoAction, deleteTodoAction, planIdeaAction, setStageAction, updateTodoAction,
} from '@/server/actions/todo';
import { ChannelIcon } from './channel-icon';
import type { Person, PostItem } from './types';

/** What a new post starts from: a day, a dropped platform, or a copied post. */
export interface PostDraft {
  day: string;
  channels?: Channel[];
  title?: string;
  format?: string;
  time?: string;
  notes?: string;
  assigneeId?: string;
}

/** Add something to either calendar, or open it to change it. Mounted fresh each time it opens. */
export function PostDialog({
  item, draft, ideas, people, meId, onClose, onDuplicate,
}: {
  /** Present when editing; absent when planning a new one. */
  item?: PostItem;
  draft?: PostDraft;
  /** On the Ideation calendar: an idea has no stage, only a way to become work. */
  ideas: boolean;
  /** Who an admin may plan for. Empty for everyone else. */
  people: Person[];
  meId: string;
  onClose: () => void;
  onDuplicate: (draft: PostDraft) => void;
}) {
  const router = useRouter();
  const { toast, undoable } = useToast();
  const [pending, startTransition] = useTransition();

  const canManage = people.length > 0;
  const readOnly = Boolean(item && !item.canRewrite);

  const [form, setForm] = useState({
    channels: item?.channels ?? draft?.channels ?? [],
    title: item?.title ?? draft?.title ?? '',
    format: item?.format ?? draft?.format ?? '',
    day: item?.day ?? draft?.day ?? '',
    time: item?.time ?? draft?.time ?? '',
    notes: item?.notes ?? draft?.notes ?? '',
    // An item nobody holds stays that way unless someone is chosen.
    assigneeId: item ? item.assignee?.id ?? '' : draft?.assigneeId ?? meId,
    stage: item?.stage ?? ('TODO' as Stage),
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const noun = ideas ? 'idea' : 'post';
  const formats = formatsFor(form.channels);
  const title = form.title.trim() || defaultTitle(form.channels, form.format, noun);
  const canSave = Boolean(title && form.day);

  const toggleChannel = (c: Channel) => {
    const channels = form.channels.includes(c)
      ? form.channels.filter((x) => x !== c)
      : [...form.channels, c];
    // A Reel stops making sense once Instagram and Facebook are both off.
    set({ channels, format: formatsFor(channels).includes(form.format) ? form.format : '' });
  };

  const payload = () => ({
    title, day: form.day, channels: form.channels, format: form.format,
    postTime: form.time, notes: form.notes,
    assigneeId: (canManage && form.assigneeId) || undefined,
    // Sent only when it was changed here, so an old status is left alone.
    stage: form.stage !== (item?.stage ?? 'TODO') ? form.stage : undefined,
  });

  const save = () => startTransition(async () => {
    const res = readOnly
      ? await setStageAction(item!.id, form.stage)
      : item ? await updateTodoAction(item.id, payload()) : await createTodoAction('marketing', { ...payload(), idea: ideas });
    if (!res.ok) {
      toast({ title: 'That did not save', description: res.error, variant: 'error' });
      return;
    }
    toast({ title: item ? 'Saved' : ideas ? 'Idea added' : 'Added to the calendar', variant: 'success' });
    onClose();
    router.refresh();
  });

  const makeWork = () => startTransition(async () => {
    // Anything typed in the window goes along with it.
    const saved = readOnly ? { ok: true as const } : await updateTodoAction(item!.id, payload());
    const res = saved.ok ? await planIdeaAction(item!.id) : saved;
    if (!res.ok) {
      toast({ title: 'Could not move it', description: res.error, variant: 'error' });
      return;
    }
    toast({ title: 'Moved to the to-do calendar', variant: 'success' });
    onClose();
    router.refresh();
  });

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{item ? (readOnly ? item.title : ideas ? 'Edit idea' : 'Edit to-do') : ideas ? 'Add an idea' : 'Add to the calendar'}</DialogTitle>
          <DialogDescription>
            {readOnly
              ? ideas
                ? `${item!.addedBy ?? 'An admin'} suggested this. You can make it a to-do, not change it.`
                : `${item!.addedBy ?? 'An admin'} planned this for you. You can update its stage, not change it.`
              : ideas
                ? 'Catch the thought now. When it is ready, move it to the to-do calendar.'
                : 'Pick one platform or several, then say what goes out and when.'}
          </DialogDescription>
        </DialogHeader>

        <form
          id="post-form"
          className="space-y-4"
          onSubmit={(e) => { e.preventDefault(); if (readOnly ? !ideas : canSave) save(); }}
        >
          <fieldset disabled={readOnly} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Platforms</Label>
              <div className="flex flex-wrap gap-1.5">
                {CHANNEL_KEYS.map((c) => (
                  <Choice key={c} on={form.channels.includes(c)} onClick={() => toggleChannel(c)}>
                    <ChannelIcon channel={c} />
                    {CHANNELS[c].label}
                  </Choice>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="post-title">What is it about?</Label>
              <Input
                id="post-title" value={form.title} maxLength={200} autoFocus
                onChange={(e) => set({ title: e.target.value })}
                placeholder={defaultTitle(form.channels, form.format, noun) || (ideas ? 'e.g. A day in the life of our designer' : 'e.g. Draft the carousel for the new website')}
              />
            </div>

            {formats.length > 0 && (
              <div className="space-y-1.5">
                <Label>Format</Label>
                <div className="flex flex-wrap gap-1.5">
                  {formats.map((f) => (
                    <Choice key={f} on={form.format === f} onClick={() => set({ format: form.format === f ? '' : f })}>
                      {f}
                    </Choice>
                  ))}
                </div>
              </div>
            )}

            <div className={cn('grid gap-3 sm:grid-cols-2', canManage && 'sm:grid-cols-3')}>
              <div className="space-y-1.5">
                <Label htmlFor="post-day">Date</Label>
                <Input
                  id="post-day" type="date" value={form.day} aria-invalid={!form.day}
                  onChange={(e) => set({ day: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="post-time">Time (optional)</Label>
                <Input id="post-time" type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} />
              </div>
              {canManage && (
                <div className="space-y-1.5">
                  <Label>For</Label>
                  <Select value={form.assigneeId} onValueChange={(v) => set({ assigneeId: v })}>
                    <SelectTrigger><SelectValue placeholder="Nobody yet" /></SelectTrigger>
                    <SelectContent>
                      {people.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.id === meId ? 'Me' : p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </fieldset>

          {!ideas && (
            <div className="space-y-1.5">
              <Label>Stage</Label>
              <div className="flex flex-wrap gap-1.5">
                {STAGE_KEYS.map((s) => (
                  <Choice key={s} on={form.stage === s} onClick={() => set({ stage: s })}>
                    <span className={cn('h-2 w-2 rounded-full', STAGES[s].dot)} />
                    {STAGES[s].label}
                  </Choice>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="post-notes">{ideas ? 'Notes' : 'Caption and notes'} (optional)</Label>
            <Textarea
              id="post-notes" value={form.notes} maxLength={3000} disabled={readOnly}
              onChange={(e) => set({ notes: e.target.value })}
              placeholder={ideas ? 'Hook, references, links that inspired it…' : 'Caption, hashtags, links to the artwork…'}
            />
          </div>
        </form>

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {item?.canRewrite && (
              <Button
                variant="ghost" className="text-destructive hover:text-destructive" disabled={pending}
                onClick={() => {
                  onClose();
                  undoable({
                    title: ideas ? 'Idea deleted' : 'To-do deleted',
                    run: () => deleteTodoAction(item.id),
                    onDone: () => router.refresh(),
                  });
                }}
              >
                <Trash2 />
                Delete
              </Button>
            )}
            {item && (
              <Button
                variant="outline" disabled={pending}
                onClick={() => onDuplicate({
                  day: form.day, channels: form.channels, title: form.title, format: form.format,
                  time: form.time, notes: form.notes, assigneeId: (canManage && form.assigneeId) || undefined,
                })}
              >
                <Copy />
                Duplicate
              </Button>
            )}
            {item && ideas && (
              <Button variant="outline" disabled={pending || (!readOnly && !canSave)} onClick={makeWork}>
                <CalendarCheck />
                Make it a to-do
              </Button>
            )}
          </div>
          <div className="flex justify-end gap-2">
            {/* An open item has a row of actions already; its corner button closes it. */}
            {!item && <Button variant="outline" onClick={onClose}>Cancel</Button>}
            {/* Someone else's idea has nothing here to save. */}
            {!(readOnly && ideas) && (
              <Button type="submit" form="post-form" loading={pending} disabled={!readOnly && !canSave}>
                {item ? 'Save' : ideas ? 'Add idea' : 'Add'}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Choice({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button" aria-pressed={on} onClick={onClick}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        on ? 'border-foreground bg-accent' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
      )}
    >
      {children}
    </button>
  );
}
