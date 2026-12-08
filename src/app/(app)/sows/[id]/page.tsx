import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Download, FileCheck2, FolderKanban, Link2, Pencil, Rocket, ShieldCheck } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { scopeFilter, can } from '@/lib/rbac';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import { sowStatusKey } from '@/lib/sow/status';
import { DeleteRecordButton } from '@/components/delete-record-button';
import { sowDeleteBlock } from '@/lib/delete-rules';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/misc';
import { formatMoney } from '@/lib/billing/money';
import { formatDate, formatDateTime } from '@/lib/utils';
import { SowActions, ReviewBanner } from './sow-actions';
import { isSowEditable } from '@/lib/sow/edit';
import { sowParty } from '@/lib/sow/party';
import type { ParsedSection } from '@/lib/sow/parse';
import { cleanInline } from '@/lib/sow/format';
import { SectionView } from '@/components/sow/section-view';

export const metadata: Metadata = { title: 'Proposal' };

export default async function SowDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission('sow', 'read');
  const { id } = await params;

  const sow = await prisma.sow.findFirst({
    where: { id, ...scopeFilter(user, 'sow') },
    include: {
      lead: true, client: { select: { id: true, name: true, email: true } },
      milestones: { orderBy: { position: 'asc' } },
      signature: true,
      shareLinks: { orderBy: { createdAt: 'desc' } },
      projects: {
        where: can(user, 'project', 'read') ? {} : { id: '__none__' },
        select: { id: true, name: true, status: true, progressPct: true },
      },
      invoices: {
        where: can(user, 'invoice', 'read') ? {} : { id: '__none__' },
        select: { id: true, number: true, total: true, currency: true, status: true },
      },
      createdBy: { select: { name: true } },
    },
  });

  if (!sow) notFound();

  const party = sowParty(sow);
  const sections = (sow.sections as unknown as ParsedSection[] | null) ?? [];

  const activeLink = sow.shareLinks.find(
    (l) => !l.revokedAt && l.expiresAt > new Date()
  );

  /**
   * Delivery starts once, from a signed proposal. Offering the button again
   * after a project exists is how you end up with two projects billing the
   * same schedule, so it becomes a link to the one already running.
   */
  const canStartProject =
    sow.status === 'SIGNED' && sow.projects.length === 0 && can(user, 'project', 'create');
  const base = process.env.NEXT_PUBLIC_APP_URL ?? '';

  return (
    <>
      <Button variant="ghost" size="sm" className="-ml-2 mb-3" asChild>
        <Link href="/sows">
          <ArrowLeft />
          Proposals
        </Link>
      </Button>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{cleanInline(sow.title)}</h1>
            <StatusBadge status={sowStatusKey(sow.status, sow.reviewStatus)} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {sow.number} ·{' '}
            {party.href ? (
              <Link href={party.href} className="hover:underline">
                {party.name}
              </Link>
            ) : (
              party.name
            )}
            {!party.isClient && (
              <Badge variant="secondary" className="ml-1.5 align-middle">Lead</Badge>
            )}
            {' · '}
            {formatMoney(sow.value.toString(), sow.currency)}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <a href={`/api/sows/${sow.id}/pdf`} target="_blank" rel="noreferrer">
              <Download />
              {sow.signature ? 'Signed PDF' : 'PDF'}
            </a>
          </Button>

          {canStartProject && (
            <Button asChild>
              <Link href={`/projects?new=1&sow=${sow.id}`}>
                <Rocket />
                Start project
              </Link>
            </Button>
          )}

          {can(user, 'sow', 'update') && isSowEditable(sow) && (
            <Button variant="outline" asChild>
              <Link href={`/sows/${sow.id}/edit`}>
                <Pencil />
                Edit
              </Link>
            </Button>
          )}
          {user.role === 'SUPER_ADMIN' && !sowDeleteBlock({ status: sow.status, hasSignature: Boolean(sow.signature) }) && (
            <DeleteRecordButton kind="sow" id={sow.id} label={sow.number} backTo="/sows" />
          )}
          <SowActions
            sowId={sow.id}
            status={sow.status}
            clientEmail={party.email}
            hasActiveLink={Boolean(activeLink)}
            permissions={{
              // A scope of work waiting for, or refused at, review cannot go out.
              canSend: can(user, 'sow', 'send')
                && sow.reviewStatus !== 'PENDING' && sow.reviewStatus !== 'REJECTED',
              canUpdate: can(user, 'sow', 'update'),
            }}
          />
        </div>
      </div>

      {sow.reviewStatus && (
        <ReviewBanner
          sowId={sow.id}
          review={sow.reviewStatus}
          note={sow.reviewNote}
          author={sow.createdBy?.name ?? null}
          price={{ value: Number(sow.value).toString(), currency: sow.currency }}
          canReview={user.role === 'SUPER_ADMIN' && can(user, 'sow', 'approve') && sow.status !== 'SIGNED'}
        />
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardContent className="space-y-5 p-5 sm:p-6">
              {/* A pasted proposal keeps everything in `sections`; show all of
                  it, the way the client will see it. */}
              {sections.length > 0 ? (
                <div>{sections.map((section, i) => <SectionView key={i} section={section} />)}</div>
              ) : (
                <>
                  <Section title="Scope of work" body={sow.scope} />
                  {sow.deliverables && <Section title="Deliverables" body={sow.deliverables} />}
                  {sow.timeline && <Section title="Timeline" body={sow.timeline} />}
                  {sow.assumptions && <Section title="Assumptions" body={sow.assumptions} />}
                  {sow.outOfScope && <Section title="Out of scope" body={sow.outOfScope} />}
                  {sow.paymentTerms && <Section title="Payment terms" body={sow.paymentTerms} />}
                </>
              )}
            </CardContent>
          </Card>

          {sow.milestones.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Payment milestones</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <ul className="divide-y">
                  {sow.milestones.map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{m.title}</p>
                        {m.dueDate && (
                          <p className="text-xs text-muted-foreground">Due {formatDate(m.dueDate)}</p>
                        )}
                      </div>
                      <Badge variant="muted">{Number(m.percentage).toFixed(0)}%</Badge>
                      <span className="w-28 text-right text-sm font-medium tabular">
                        {formatMoney(m.amount.toString(), sow.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {sow.projects.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <FolderKanban className="h-4 w-4" />
                  Delivery
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-0">
                {sow.projects.map((p) => (
                  <Link
                    key={p.id}
                    href={`/projects/${p.id}`}
                    className="block rounded-md border p-2.5 transition-colors hover:bg-accent/50"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium">{p.name}</span>
                      <StatusBadge status={p.status} />
                    </div>
                    <Progress value={p.progressPct} className="h-1.5" />
                    <p className="mt-1 text-xs text-muted-foreground tabular">{p.progressPct}% complete</p>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          {sow.signature ? (
            <Card className="border-success/40">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileCheck2 className="h-4 w-4 text-success" />
                  Signature record
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-0 text-sm">
                <Detail label="Signer" value={sow.signature.signerName} />
                {sow.signature.signerTitle && (
                  <Detail label="Title" value={sow.signature.signerTitle} />
                )}
                <Detail label="Email" value={sow.signature.signerEmail} />
                <Detail label="Signed at" value={formatDateTime(sow.signature.signedAt)} />
                <Detail label="IP address" value={sow.signature.ipAddress} />
                <div className="pt-1">
                  <p className="text-xs text-muted-foreground">Document hash (SHA-256)</p>
                  <p className="break-all font-mono text-[10px]">{sow.signature.documentHash}</p>
                </div>
                <p className="rounded-md bg-muted/50 p-2 text-[11px] leading-relaxed text-muted-foreground">
                  {sow.signature.consentText}
                </p>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Not signed yet</CardTitle>
              </CardHeader>
              <CardContent className="pt-0 text-sm text-muted-foreground">
                Share a signing link with the client to capture their e-signature.
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Link2 className="h-4 w-4" />
                Share links
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              {sow.shareLinks.length === 0 ? (
                <p className="text-sm text-muted-foreground">No links created yet.</p>
              ) : (
                sow.shareLinks.map((link) => {
                  const expired = link.expiresAt < new Date();
                  return (
                    <div key={link.id} className="rounded-md border p-2.5 text-xs">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        {link.revokedAt ? (
                          <Badge variant="destructive">Revoked</Badge>
                        ) : expired ? (
                          <Badge variant="muted">Expired</Badge>
                        ) : (
                          <Badge variant="success">Active</Badge>
                        )}
                        <span className="text-muted-foreground">
                          {link.viewCount} view{link.viewCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      {!link.revokedAt && !expired && (
                        <p className="break-all text-muted-foreground">
                          {base}/sign/{link.token}
                        </p>
                      )}
                      <p className="mt-1 text-muted-foreground">
                        Expires {formatDate(link.expiresAt)}
                        {link.lastViewedAt ? ` · last opened ${formatDate(link.lastViewedAt)}` : ''}
                      </p>
                    </div>
                  );
                })
              )}
              <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0" />
                Links expire automatically after 30 days and can be revoked at any time.
              </p>
            </CardContent>
          </Card>

          {sow.invoices.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Invoices</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-0">
                {sow.invoices.map((inv) => (
                  <Link
                    key={inv.id}
                    href={`/invoices/${inv.id}`}
                    className="flex items-center justify-between rounded-md border p-2.5 text-sm transition-colors hover:bg-accent/50"
                  >
                    <span className="font-medium">{inv.number}</span>
                    <span className="tabular">{formatMoney(inv.total.toString(), inv.currency)}</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Section({ title, body }: { title: string; body: string }) {
  return (
    <section>
      <h2 className="mb-1.5 text-sm font-semibold">{title}</h2>
      <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{body}</p>
    </section>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right">{value}</span>
    </div>
  );
}
