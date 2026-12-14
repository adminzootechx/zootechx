'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Save } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import { createProgressLogAction } from '@/server/actions/crm';

/** Radix Select cannot hold an empty value. */
const NONE = 'none';

export function ProgressLogForm({ projects }: { projects: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [form, setForm] = useState({
    projectId: projects[0]?.id ?? NONE,
    logDate: new Date().toISOString().slice(0, 10),
    summary: '',
    blockers: '',
    nextSteps: '',
  });

  const submit = () => {
    startTransition(async () => {
      const res = await createProgressLogAction({
        ...form,
        projectId: form.projectId === NONE ? undefined : form.projectId,
        blockers: form.blockers || undefined,
        nextSteps: form.nextSteps || undefined,
      });
      if (!res.ok) {
        toast({ title: 'Could not save log', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: 'Progress logged', variant: 'success' });
      router.push('/progress-logs');
    });
  };

  return (
    <Card className="max-w-2xl">
      <CardContent className="space-y-4 p-5">
        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label>Project (optional)</Label>
            <Select value={form.projectId} onValueChange={(v) => setForm({ ...form, projectId: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No project</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="date">Date</Label>
          <Input
            id="date" type="date" value={form.logDate}
            onChange={(e) => setForm({ ...form, logDate: e.target.value })}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="summary">What did you work on?</Label>
          <Textarea
            id="summary" value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
            placeholder="Reworked the points expiry job to handle tier transitions in one pass."
            className="min-h-[100px]"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="blockers">Blockers (optional)</Label>
          <Textarea
            id="blockers" value={form.blockers}
            onChange={(e) => setForm({ ...form, blockers: e.target.value })}
            placeholder="Waiting on sandbox rate limits being raised."
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="next">Next steps (optional)</Label>
          <Textarea
            id="next" value={form.nextSteps}
            onChange={(e) => setForm({ ...form, nextSteps: e.target.value })}
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => router.back()}>Cancel</Button>
          <Button onClick={submit} loading={pending} disabled={form.summary.trim().length < 5}>
            <Save />
            Save log
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
