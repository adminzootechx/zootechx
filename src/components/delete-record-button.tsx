'use client';

import { useState } from 'react';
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
  const { undoable } = useToast();
  const [open, setOpen] = useState(false);

  const remove = () => {
    // Leave the page at once; the delete itself waits out the undo window.
    const here = window.location.pathname;
    setOpen(false);
    router.push(backTo);
    undoable({
      title: `${label} deleted`,
      run: () => (kind === 'sow' ? deleteSowAction(id)
        : kind === 'project' ? deleteProjectAction(id)
        : deleteInvoiceAction(id)),
      onUndo: () => router.push(here),
      onError: () => router.push(here),
      onDone: () => router.refresh(),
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
            <DialogDescription>{note ? `${note} ` : ''}You can undo it for a few seconds afterwards.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={remove}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
