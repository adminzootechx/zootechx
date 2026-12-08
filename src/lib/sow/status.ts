/**
 * What a proposal's status badge says. A draft written by staff goes to the
 * admin first, so while it is a draft its review decides the label: To review,
 * Accepted or Rejected. One the admin wrote needs no review, so it reads
 * Ready to send. Once it is sent, the sending stage (Sent, Viewed,
 * Signed and so on) shows instead.
 */
export function sowStatusKey(status: string, reviewStatus?: string | null): string {
  if (status !== 'DRAFT') return status;
  if (!reviewStatus) return 'READY_TO_SEND';
  if (reviewStatus === 'PENDING') return 'TO_REVIEW';
  return reviewStatus; // ACCEPTED or REJECTED
}
