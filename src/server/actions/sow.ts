'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { generateToken, sha256 } from '@/lib/crypto';
import { requirePermission, requestContext } from '@/lib/session';
import { can, scopeFilter } from '@/lib/rbac';
import { editorText, isSowEditable, normaliseText, scopeFrom } from '@/lib/sow/edit';
import { sowSections } from '@/lib/sow/render-signed';
import { deliverMessage, queueEmail } from '@/lib/jobs/outbound';
import { sowSchema, sowSignSchema } from '@/lib/validators';
import { parseSowText, type ParsedSection } from '@/lib/sow/parse';
import { cleanInline } from '@/lib/sow/format';
import { renderAndStoreSignedSow } from '@/lib/sow/render-signed';
import { Prisma, type Currency } from '@prisma/client';
import { isCurrency } from '@/lib/currencies';
import type { ActionResult } from './billing';
import { sowParty } from '@/lib/sow/party';
import { stateNameFromCode } from '@/lib/billing/gst';

/**
 * SOW lifecycle and e-signature.
 *
 * Public links are tokenised, expire after SHARE_LINK_DAYS, and can be revoked
 * by hand. Signing captures name, email, IP, user agent, an explicit consent
 * statement and a SHA-256 of the document content — the hash is what proves
 * *what* was agreed to, since the SOW text could otherwise be edited later.
 */

const SHARE_LINK_DAYS = 30;

/**
 * Next free proposal number for this year. Based on the highest number in use,
 * not the row count: counting breaks as soon as any proposal is deleted.
 */
async function nextNumber(): Promise<string> {
  const prefix = `SOW/${new Date().getFullYear()}/`;
  const rows = await prisma.sow.findMany({ where: { number: { startsWith: prefix } }, select: { number: true } });
  const max = rows.reduce((m, r) => Math.max(m, Number(r.number.slice(prefix.length)) || 0), 0);
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}

/**
 * Canonical string hashed at signing time.
 *
 * This must cover exactly what the signer was shown. A proposal created by
 * pasting text keeps its content in `sections`, so hashing only the legacy
 * scope fields would produce a proof of something the client never saw.
 */
function documentContent(sow: {
  number: string; title: string; scope: string;
  deliverables: string | null; assumptions: string | null;
  outOfScope: string | null; timeline: string | null;
  paymentTerms: string | null; value: { toString(): string }; currency: string;
  sections?: unknown;
}): string {
  const parsed = sow.sections as ParsedSection[] | null | undefined;

  const body = parsed?.length
    ? parsed
        .map((sec) => [
          `${sec.number ?? ''} ${sec.title}`.trim(),
          ...sec.body,
          ...(sec.table?.rows.map((r) => r.join(' | ')) ?? []),
        ].join('\n'))
        .join('\n---\n')
    : [
        sow.scope, sow.deliverables ?? '', sow.assumptions ?? '',
        sow.outOfScope ?? '', sow.timeline ?? '', sow.paymentTerms ?? '',
      ].join('\n---\n');

  return [sow.number, sow.title, body, `${sow.currency} ${sow.value.toString()}`].join('\n===\n');
}

/**
 * A scope of work written by anyone but the admin goes to the admin first.
 * Returns the review status to store on a new proposal.
 */
function reviewOnCreate(role: string): 'PENDING' | null {
  return role === 'SUPER_ADMIN' ? null : 'PENDING';
}

/** Tells the admin a scope of work is waiting for them. */
async function notifySubmitted(sow: { id: string; number: string; title: string }, by: string) {
  await notify({
    type: 'SYSTEM',
    title: `Scope of work to review — ${sow.number}`,
    body: `${by} sent "${sow.title}" for your review.`,
    linkUrl: `/sows/${sow.id}`,
    roles: ['SUPER_ADMIN'],
  }).catch(() => undefined);
}

/**
 * The lead or client a new proposal is for must be one this person can see.
 * Exactly one of the two is given.
 */
async function assertParty(
  user: Awaited<ReturnType<typeof requirePermission>>,
  party: { clientId?: string; leadId?: string }
): Promise<string | null> {
  if (Boolean(party.clientId) === Boolean(party.leadId)) {
    return 'Choose one lead or one client for this proposal.';
  }
  if (party.leadId) {
    if (!can(user, 'lead', 'read')) return 'You cannot write a proposal for a lead.';
    const lead = await prisma.lead.findFirst({
      where: { id: party.leadId, deletedAt: null, ...scopeFilter(user, 'lead') },
      select: { id: true },
    });
    if (!lead) return 'That lead no longer exists.';
  } else {
    if (!can(user, 'client', 'read')) return 'You cannot write a proposal for a client.';
    const client = await prisma.client.findFirst({
      where: { id: party.clientId, deletedAt: null },
      select: { id: true },
    });
    if (!client) return 'That client no longer exists.';
  }
  return null;
}

/**
 * The admin's decision on a scope of work someone else wrote. Accepting lets
 * the admin send it to the client; rejecting sends it back with a reason.
 */
export async function reviewSowAction(
  sowId: string,
  decision: 'ACCEPT' | 'REJECT',
  note?: string,
  price?: { value: string; currency: string }
): Promise<ActionResult> {
  try {
    const user = await requirePermission('sow', 'approve');
    if (user.role !== 'SUPER_ADMIN') return { ok: false, error: 'Only the admin reviews a scope of work.' };
    if (decision !== 'ACCEPT' && decision !== 'REJECT') return { ok: false, error: 'Choose accept or reject.' };
    const reason = String(note ?? '').trim().slice(0, 1000);
    if (decision === 'REJECT' && reason.length < 2) return { ok: false, error: 'Say why it is rejected.' };
    // Accepting sets the price: the person who wrote it cannot.
    const value = String(price?.value ?? '').replace(/[,\s]/g, '');
    if (decision === 'ACCEPT') {
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) return { ok: false, error: 'Enter the value as a number.' };
      if (!isCurrency(String(price?.currency))) return { ok: false, error: 'Choose a currency from the list.' };
    }

    const sow = await prisma.sow.findFirst({
      where: { id: String(sowId) },
      select: { id: true, number: true, title: true, status: true, reviewStatus: true, createdById: true },
    });
    if (!sow) return { ok: false, error: 'That proposal no longer exists.' };
    if (sow.status !== 'DRAFT') return { ok: false, error: 'This proposal has already gone to the client.' };
    if (sow.reviewStatus !== 'PENDING') return { ok: false, error: 'This scope of work is not waiting for review.' };

    const status = decision === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';
    await prisma.sow.update({
      where: { id: sow.id },
      data: {
        reviewStatus: status, reviewNote: reason || null, reviewedAt: new Date(), reviewedById: user.id,
        ...(decision === 'ACCEPT' ? { value, currency: price!.currency as Currency } : {}),
      },
    });

    const { ip, userAgent } = await requestContext();
    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: decision === 'ACCEPT' ? 'sow.accept' : 'sow.reject', entity: 'sow', entityId: sow.id,
      summary: decision === 'ACCEPT'
        ? `Accepted ${sow.number} at ${price!.currency} ${value}`
        : `Rejected ${sow.number}: ${reason}`,
      ip, userAgent,
    });

    if (sow.createdById && sow.createdById !== user.id) {
      await notify({
        type: 'SYSTEM',
        title: `${sow.number} ${decision === 'ACCEPT' ? 'accepted' : 'rejected'}`,
        body: decision === 'ACCEPT'
          ? `The admin accepted "${sow.title}".`
          : `The admin rejected "${sow.title}": ${reason}`,
        linkUrl: `/sows/${sow.id}`,
        alsoUserIds: [sow.createdById],
      }).catch(() => undefined);
    }

    revalidatePath(`/sows/${sow.id}`);
    revalidatePath('/sows');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

export async function createSowAction(raw: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const parsed = sowSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const user = await requirePermission('sow', 'create');
    const partyError = await assertParty(user, parsed.data);
    if (partyError) return { ok: false, error: partyError };
    const sow = await prisma.sow.create({
      data: {
        number: await nextNumber(),
        reviewStatus: reviewOnCreate(user.role),
        title: parsed.data.title,
        clientId: parsed.data.clientId,
        leadId: parsed.data.leadId,
        scope: parsed.data.scope,
        deliverables: parsed.data.deliverables,
        assumptions: parsed.data.assumptions,
        outOfScope: parsed.data.outOfScope,
        timeline: parsed.data.timeline,
        paymentTerms: parsed.data.paymentTerms,
        currency: user.role === 'SUPER_ADMIN' ? parsed.data.currency : 'INR',
        value: parsed.data.value.replace(/[,\s]/g, ''),
        startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : null,
        endDate: parsed.data.endDate ? new Date(parsed.data.endDate) : null,
        createdById: user.id,
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'sow.create', entity: 'sow', entityId: sow.id,
      summary: `Created ${sow.number} — ${sow.title}`,
    });
    if (sow.reviewStatus === 'PENDING') await notifySubmitted(sow, user.name);

    revalidatePath('/sows');
    return { ok: true, data: { id: sow.id } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Create a tokenised public link and email it to the client. */
export async function shareSowAction(
  sowId: string,
  options: { email?: string; expiryDays?: number } = {}
): Promise<ActionResult<{
  url: string;
  expiresAt: string;
  /** False when an address was given and the message did not reach it. */
  emailed: boolean;
  emailError?: string;
}>> {
  try {
    const user = await requirePermission('sow', 'send');
    const ctx = await requestContext();

    const sow = await prisma.sow.findUniqueOrThrow({
      where: { id: sowId },
      include: { lead: true, client: { select: { name: true, email: true } } },
    });

    if (sow.status === 'SIGNED') {
      return { ok: false, error: 'This SOW has already been signed.' };
    }
    if (sow.reviewStatus === 'PENDING' || sow.reviewStatus === 'REJECTED') {
      return { ok: false, error: 'Accept this scope of work before sending it to the client.' };
    }

    const token = generateToken(24);
    const expiresAt = new Date(Date.now() + (options.expiryDays ?? SHARE_LINK_DAYS) * 86_400_000);

    await prisma.shareLink.create({
      data: { token, kind: 'SOW', sowId, createdById: user.id, expiresAt },
    });

    const base = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
    const url = `${base}/sign/${token}`;
    const party = sowParty(sow);
    const to = options.email ?? party.email;

    let emailed = false;
    let emailError: string | undefined;

    if (to) {
      const message = await queueEmail({
        to,
        subject: `Statement of Work ${sow.number} — ${sow.title}`,
        html: `
          <p>Hi ${party.name},</p>
          <p>Please review and sign the statement of work for <strong>${sow.title}</strong>.</p>
          <p><a href="${url}">Review and sign the SOW</a></p>
          <p style="color:#666;font-size:12px">This link expires on ${expiresAt.toLocaleDateString('en-IN')}.</p>`,
        entity: 'sow',
        entityId: sowId,
      });

      /**
       * Queueing is not sending. On Vercel's Hobby plan the only scheduled run
       * is once a day, so a message left in the queue sat there until 01:30
       * while the proposal showed as Sent and nobody was waiting for it. The
       * queue is for retrying what failed, not for the first attempt.
       */
      emailed = await deliverMessage(message.id).catch(() => false);
      if (!emailed) {
        const attempted = await prisma.outboundMessage.findUnique({
          where: { id: message.id },
          select: { lastError: true },
        });
        emailError =
          attempted?.lastError ??
          'The message is queued but was not delivered. It will be retried.';
      }
    }

    // A proposal is Sent when it reached someone. A link created but never
    // delivered is a draft with a URL, and saying otherwise is how a client
    // ends up waiting for something nobody sent.
    if (emailed || !to) {
      await prisma.sow.update({
        where: { id: sowId },
        data: { status: sow.status === 'DRAFT' ? 'SENT' : sow.status, sentAt: sow.sentAt ?? new Date() },
      });
    }

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'sow.share', entity: 'sow', entityId: sowId,
      summary: to
        ? `Shared ${sow.number} with ${to} — ${emailed ? 'delivered' : `NOT delivered: ${emailError}`}`
        : `Shared ${sow.number} as a tokenised link, expiring ${expiresAt.toISOString().slice(0, 10)}`,
      metadata: { expiresAt: expiresAt.toISOString(), emailed, emailError },
      ip: ctx.ip,
    });

    revalidatePath(`/sows/${sowId}`);
    return { ok: true, data: { url, expiresAt: expiresAt.toISOString(), emailed, emailError } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Manual revocation — kills every outstanding link for this SOW. */
export async function revokeSowLinksAction(sowId: string): Promise<ActionResult<{ revoked: number }>> {
  try {
    const user = await requirePermission('sow', 'update');
    const ctx = await requestContext();

    const result = await prisma.shareLink.updateMany({
      where: { sowId, revokedAt: null },
      data: { revokedAt: new Date(), revokedById: user.id },
    });

    await prisma.sow.updateMany({
      where: { id: sowId, status: { in: ['SENT', 'VIEWED'] } },
      data: { status: 'REVOKED' },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'sow.revoke', entity: 'sow', entityId: sowId,
      summary: `Revoked ${result.count} share link(s)`,
      ip: ctx.ip,
    });

    revalidatePath(`/sows/${sowId}`);
    return { ok: true, data: { revoked: result.count } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/**
 * Public: resolve a token to a viewable SOW.
 * Returns a discriminated reason so the page can distinguish expired from
 * revoked from never-existed, without leaking whether a token was ever valid.
 */
export async function resolveSowToken(token: string) {
  const link = await prisma.shareLink.findUnique({
    where: { token },
    include: {
      sow: {
        include: {
          lead: true, client: { select: { name: true, legalName: true } },
          milestones: { orderBy: { position: 'asc' } },
          signature: true,
        },
      },
    },
  });

  if (!link || link.kind !== 'SOW' || !link.sow) return { ok: false as const, reason: 'not_found' as const };
  if (link.revokedAt) return { ok: false as const, reason: 'revoked' as const };
  if (link.expiresAt < new Date()) return { ok: false as const, reason: 'expired' as const };

  // Record the view. Fire-and-forget so a tracking failure never blocks access.
  const ctx = await requestContext();
  await prisma.shareLink
    .update({
      where: { id: link.id },
      data: { viewCount: { increment: 1 }, lastViewedAt: new Date(), lastViewedIp: ctx.ip },
    })
    .catch(() => undefined);

  if (link.sow.status === 'SENT') {
    await prisma.sow.update({
      where: { id: link.sow.id },
      data: { status: 'VIEWED', viewedAt: new Date() },
    }).catch(() => undefined);

    await notify({
      type: 'SOW_VIEWED',
      title: `${link.sow.number} was opened`,
      body: `${sowParty(link.sow).name} viewed the SOW.`,
      linkUrl: `/sows/${link.sow.id}`,
      roles: ['SUPER_ADMIN'],
      alsoUserIds: link.sow.createdById ? [link.sow.createdById] : [],
    }).catch(() => undefined);
  }

  return { ok: true as const, sow: link.sow, expiresAt: link.expiresAt };
}

/**
 * Public: capture the e-signature.
 * Stores signer identity, IP, user agent, consent text and the document hash.
 */
export async function signSowAction(raw: unknown): Promise<ActionResult<{ number: string }>> {
  try {
    const parsed = sowSignSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Check the highlighted fields.', fieldErrors: parsed.error.flatten().fieldErrors };
    }

    const link = await prisma.shareLink.findUnique({
      where: { token: parsed.data.token },
      include: { sow: { include: { client: true, lead: true } } },
    });

    if (!link?.sow || link.kind !== 'SOW') return { ok: false, error: 'This link is no longer valid.' };
    if (link.revokedAt) return { ok: false, error: 'This link has been revoked.' };
    if (link.expiresAt < new Date()) return { ok: false, error: 'This link has expired.' };
    if (link.sow.status === 'SIGNED') return { ok: false, error: 'This SOW has already been signed.' };

    const h = await headers();
    const forwarded = h.get('x-forwarded-for');
    const ip = (forwarded ? forwarded.split(',')[0].trim() : h.get('x-real-ip')) ?? 'unknown';
    const userAgent = h.get('user-agent') ?? 'unknown';

    const consentText =
      'I confirm that I am authorised to sign on behalf of the client, that I have read and ' +
      'agree to this Statement of Work, and that this electronic signature is legally binding ' +
      'and has the same effect as a handwritten signature.';

    const documentHash = sha256(documentContent(link.sow));

    const sow = await prisma.$transaction(async (tx) => {
      // Claim the proposal first. If it was edited (or signed) since it was
      // read above, the hash no longer describes it, so nothing is recorded.
      const claimed = await tx.sow.updateMany({
        where: { id: link.sow!.id, updatedAt: link.sow!.updatedAt, status: { not: 'SIGNED' } },
        data: { status: 'SIGNED' },
      });
      if (claimed.count !== 1) {
        throw new Error('This proposal changed while you were signing. Please ask for a new link.');
      }

      await tx.sowSignature.create({
        data: {
          sowId: link.sow!.id,
          signerName: parsed.data.signerName,
          signerEmail: parsed.data.signerEmail,
          signerTitle: parsed.data.signerTitle,
          ipAddress: ip,
          userAgent,
          signatureData: parsed.data.signature,
          consentText,
          documentHash,
        },
      });

      /**
       * A signature is what makes someone a client.
       *
       * Until this moment the proposal belonged to a lead and no client record
       * existed — so the directory, the reports and the portal only ever
       * contain companies that have actually agreed to something. Inside the
       * transaction with the signature, because a client created against a
       * signature that then failed to save would be a company nobody sold to.
       */
      let clientId = link.sow!.clientId;
      const lead = link.sow!.lead;

      if (!clientId && lead) {
        const client =
          // The lead may have been converted by hand in the meantime; reuse
          // that client rather than creating a second one for the same company.
          (lead.convertedClientId
            ? await tx.client.findUnique({ where: { id: lead.convertedClientId } })
            : null) ??
          (await tx.client.create({
            data: {
              name: lead.company?.trim() || lead.name,
              email: lead.email ?? '',
              phone: lead.phone,
              city: lead.city,
              stateCode: lead.stateCode,
              // A lead carries only the code. Invoices read place of supply
              // from the name, so deriving it here is what keeps a tax invoice
              // for a converted lead from going out without one.
              stateName: stateNameFromCode(lead.stateCode),
              currency: lead.currency === 'USD' ? 'USD' : 'INR',
              accountManagerId: lead.ownerId,
              notes: lead.requirement,
            },
          }));

        clientId = client.id;

        await tx.lead.update({
          where: { id: lead.id },
          data: {
            status: 'WON',
            convertedClientId: client.id,
            convertedAt: lead.convertedAt ?? new Date(),
          },
        });

        await audit(
          {
            actorEmail: parsed.data.signerEmail,
            action: 'lead.convert',
            entity: 'lead',
            entityId: lead.id,
            summary: `${lead.company || lead.name} became a client by signing ${link.sow!.number}`,
            metadata: { clientId: client.id, sowId: link.sow!.id },
            ip,
            userAgent,
          },
          tx
        );
      }

      const updated = await tx.sow.update({
        where: { id: link.sow!.id },
        data: { status: 'SIGNED', signedAt: new Date(), clientId },
      });

      await audit(
        {
          actorEmail: parsed.data.signerEmail,
          action: 'sow.sign',
          entity: 'sow',
          entityId: updated.id,
          summary: `${updated.number} signed by ${parsed.data.signerName} (${parsed.data.signerEmail})`,
          metadata: { ip, documentHash, userAgent },
          ip,
          userAgent,
        },
        tx
      );

      return updated;
    });

    // Produce the fixed record of what was agreed. Deliberately outside the
    // transaction: a rendering failure must not roll back a valid signature.
    const signedPdfKey = await renderAndStoreSignedSow(sow.id);

    await notify({
      type: 'SOW_SIGNED',
      title: `${sow.number} signed`,
      body:
        `${parsed.data.signerName} signed on behalf of ${sowParty(link.sow).name}.` +
        (signedPdfKey ? ' The signed PDF is ready.' : ' The signed PDF could not be rendered — regenerate it from the proposal.'),
      linkUrl: `/sows/${sow.id}`,
      roles: ['SUPER_ADMIN'],
      alsoUserIds: sow.createdById ? [sow.createdById] : [],
    });

    revalidatePath(`/sows/${sow.id}`);
    return { ok: true, data: { number: sow.number } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}


/** Preview only — parse pasted text without saving anything. */
export async function previewSowTextAction(text: string) {
  await requirePermission('sow', 'create');
  return parseSowText(text);
}

/**
 * Create a proposal from pasted text.
 *
 * The text is parsed into sections, stored alongside the original paste so it
 * can be re-parsed later, and rendered into the house template on demand.
 */
export async function createSowFromTextAction(input: {
  /** Exactly one of these. A proposal for a lead becomes one for a client on signature. */
  clientId?: string;
  leadId?: string;
  title?: string;
  text: string;
  value?: string;
  currency?: string;
}): Promise<ActionResult<{ id: string; number: string; sections: number }>> {
  try {
    const user = await requirePermission('sow', 'create');
    if (input.currency !== undefined && !isCurrency(input.currency)) {
      return { ok: false, error: 'Choose a currency from the list.' };
    }

    const partyError = await assertParty(user, input);
    if (partyError) return { ok: false, error: partyError };

    const parsed = parseSowText(input.text);

    if (parsed.sections.length === 0) {
      return {
        ok: false,
        error: 'No sections were found. Number your headings like "1. Introduction" and try again.',
      };
    }

    const title = (cleanInline(input.title ?? '') || parsed.title || 'Untitled proposal').slice(0, 200);
    const value = (input.value ?? parsed.detectedValue ?? '0').replace(/[,\s]/g, '');
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) {
      return { ok: false, error: 'Enter the amount as a number, like 50000 or 50000.50.' };
    }

    // The scope column stays populated for the existing detail view and the
    // client portal, which read it directly.
    const scope = scopeFrom(parsed.sections, title);

    const sow = await prisma.sow.create({
      data: {
        number: await nextNumber(),
        reviewStatus: reviewOnCreate(user.role),
        title,
        clientId: input.clientId,
        leadId: input.leadId,
        scope,
        sections: parsed.sections as unknown as Prisma.InputJsonValue,
        sourceText: input.text,
        // Only the admin prices a proposal; a staff draft starts in rupees and
        // the admin sets the currency when accepting it.
        currency: (user.role === 'SUPER_ADMIN' ? input.currency ?? 'INR' : 'INR') as Currency,
        value,
        createdById: user.id,
      },
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'sow.create', entity: 'sow', entityId: sow.id,
      summary: `Created ${sow.number} from pasted text — ${parsed.sections.length} sections, ${title}`,
      metadata: { sections: parsed.sections.length, detectedValue: parsed.detectedValue },
    });
    if (sow.reviewStatus === 'PENDING') await notifySubmitted(sow, user.name);

    revalidatePath('/sows');
    return { ok: true, data: { id: sow.id, number: sow.number, sections: parsed.sections.length } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/**
 * Change a proposal that has not been signed.
 *
 * Anyone holding a signing link was sent the old wording, so a change cancels
 * every link and puts the proposal back to Draft: it has to be sent again.
 */
export async function updateSowAction(
  sowId: string,
  input: { title: string; text: string; value: string; currency: string }
): Promise<ActionResult<{ changed: boolean; linksCancelled: number }>> {
  try {
    const user = await requirePermission('sow', 'update');
    const ctx = await requestContext();

    const sow = await prisma.sow.findFirst({
      where: { id: sowId, ...(scopeFilter(user, 'sow') as Prisma.SowWhereInput) },
      include: { signature: { select: { id: true } } },
    });
    if (!sow) return { ok: false, error: 'That proposal no longer exists.' };

    const signedError = 'This proposal has been signed and can no longer be changed.';
    if (!isSowEditable(sow)) return { ok: false, error: signedError };

    const title = cleanInline(String(input.title ?? '')).slice(0, 200);
    if (!title) return { ok: false, error: 'Give the proposal a title.' };

    // Value and currency are the admin's to set; anyone else keeps what is stored.
    const pricing = user.role === 'SUPER_ADMIN';
    const value = pricing ? String(input.value ?? '').replace(/[,\s]/g, '') : sow.value.toString();
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) {
      return { ok: false, error: 'Enter the value as a number.' };
    }
    if (pricing && !isCurrency(input.currency)) {
      return { ok: false, error: 'Choose a currency from the list.' };
    }
    input = { ...input, currency: pricing ? input.currency : sow.currency };

    const text = normaliseText(String(input.text ?? ''));
    if (text.length > 200_000) return { ok: false, error: 'That text is too long.' };

    const changed: string[] = [];
    if (title !== sow.title) changed.push('title');
    if (Number(value) !== Number(sow.value) || input.currency !== sow.currency) changed.push('value');

    // Left untouched, the stored sections are kept exactly as they are rather
    // than parsed a second time.
    let content: Prisma.SowUpdateManyMutationInput = {};
    if (text !== editorText(sow.sourceText, sowSections(sow))) {
      const parsed = parseSowText(text);
      if (parsed.sections.length === 0) {
        return {
          ok: false,
          error: 'No sections were found. Number your headings like "1. Introduction".',
        };
      }
      content = {
        sections: parsed.sections as unknown as Prisma.InputJsonValue,
        sourceText: text,
        scope: scopeFrom(parsed.sections, title),
      };
      changed.push('wording');
    }

    if (changed.length === 0) return { ok: true, data: { changed: false, linksCancelled: 0 } };

    const linksCancelled = await prisma.$transaction(async (tx) => {
      // Re-checked in the write itself: a client may be signing this very moment.
      const updated = await tx.sow.updateMany({
        where: { id: sow.id, status: { not: 'SIGNED' }, signature: null },
        data: {
          ...content,
          title,
          value,
          currency: input.currency as Currency,
          status: 'DRAFT',
          sentAt: null,
          viewedAt: null,
          rejectedAt: null,
          rejectionReason: null,
        },
      });
      if (updated.count !== 1) throw new Error(signedError);

      const links = await tx.shareLink.updateMany({
        where: { sowId: sow.id, revokedAt: null },
        data: { revokedAt: new Date(), revokedById: user.id },
      });
      return links.count;
    });

    await audit({
      actorId: user.id, actorEmail: user.email, actorRole: user.role,
      action: 'sow.update', entity: 'sow', entityId: sow.id,
      summary:
        `Edited ${sow.number} (${changed.join(', ')})` +
        (linksCancelled ? ` and cancelled ${linksCancelled} signing link(s)` : ''),
      metadata: {
        changed,
        previous: { title: sow.title, value: sow.value.toString(), currency: sow.currency },
      },
      ip: ctx.ip,
    });

    revalidatePath(`/sows/${sow.id}`);
    revalidatePath('/sows');
    return { ok: true, data: { changed: true, linksCancelled } };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}
