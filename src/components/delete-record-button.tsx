'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { deleteInvoiceAction, deleteProjectAction, deleteSowAction } from '@/server/actions/delete';

/** Admin's Delete button, with a confirmation, for a proposal or an invoice. */
export function DeleteRecordButton({
  kind, id, label, backTo, note,
}: {
  kind: 'sow' | 'invoice' | 'project';
  id: string;
  /** What is being deleted, e.g. "SOW/2026/0006". */
  label: string;
  backTo: string;
  /** Extra line in the confirmation, e.g. what goes with it. */
  note?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const remove = () => {
    startTransition(async () => {
      const res = kind === 'sow' ? await deleteSowAction(id)
        : kind === 'project' ? await deleteProjectAction(id)
        : await deleteInvoiceAction(id);
      if (!res.ok) {
        toast({ title: 'Could not delete', description: res.error, variant: 'error' });
        return;
      }
      toast({ title: `${label} deleted`, variant: 'success' });
      setOpen(false);
      router.push(backTo);
      router.refresh();
    });
  };

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} className="text-destructive hover:text-destructive">
        <Trash2 />
        Delete
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete {label}?</DialogTitle>
            <DialogDescription>{note ? `${note} ` : ''}This removes it for good and cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={remove} loading={pending}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
