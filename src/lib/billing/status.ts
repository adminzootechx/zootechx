/**
 * What to call an invoice's status on screen.
 *
 * Approving locks an invoice and moves it to SENT whether or not anything went
 * to the client. `sentAt` is only set when it actually did, so the two can be
 * told apart.
 */
export function invoiceStatusKey(status: string, sentAt: Date | string | null): string {
  return status === 'SENT' && !sentAt ? 'NOT_SENT' : status;
}
