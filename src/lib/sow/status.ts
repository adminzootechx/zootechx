/**
 * What a proposal's status badge says. A draft written by staff goes to the
 * admin first: To review while it waits, Rejected if turned down. Once the
 * admin accepts it, or if the admin wrote it, it reads Ready to send. Once it is sent, the sending stage (Sent, Viewed,
 * Signed and so on) shows instead.
 */
export function sowStatusKey(status: string, reviewStatus?: string | null): string {
  if (status !== 'DRAFT') return status;
  if (reviewStatus === 'PENDING') return 'TO_REVIEW';
  if (reviewStatus === 'REJECTED') return 'REJECTED';
  return 'READY_TO_SEND'; // accepted, or written by the admin
}
