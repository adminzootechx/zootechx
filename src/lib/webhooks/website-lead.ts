import { z } from 'zod';
import { prisma } from '@/lib/db';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { hmacSha256, timingSafeEqual } from '@/lib/crypto';
import { normaliseEmail, normalisePhoneDigits } from '@/lib/utils';

/**
 * Leads sent from the ZootechX website (the chatbot's "Leave my details" form).
 *
 * The website signs each delivery: header `x-zx-timestamp` (unix seconds) and
 * `x-zx-signature` = hex HMAC-SHA256 of `${timestamp}.${rawBody}` under the
 * shared WEBSITE_LEAD_SECRET. Deliveries older than five minutes are refused,
 * so a captured request cannot be replayed later.
 *
 * Idempotent on the website's lead id (stored as Lead.externalId): a retry of
 * the same delivery never creates a second lead. A visitor who already exists
 * (same email or phone) gets the enquiry added to their existing lead instead
 * of a duplicate record — the same rule the "New lead" form follows.
 */

const MAX_AGE_SECONDS = 5 * 60;

const turn = z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(1000) });

export const websiteLeadSchema = z
  .object({
    id: z.string().min(8).max(100),
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(200).optional().or(z.literal('')),
    phone: z.string().trim().max(30).optional().or(z.literal('')),
    /** What the visitor picked in "What do you need?" (the website's service names). */
    services: z.array(z.string().trim().min(1).max(60)).max(8).optional(),
    message: z.string().trim().max(1000).optional().or(z.literal('')),
    page: z.string().trim().max(300).optional(),
    transcript: z.array(turn).max(12).optional(),
  })
  .refine((d) => Boolean(d.email || d.phone), { message: 'Give an email or a phone number', path: ['email'] });

export type WebsiteLead = z.infer<typeof websiteLeadSchema>;

type Result = { status: number; body: Record<string, unknown> };

export function verifyWebsiteSignature(
  rawBody: string,
  headers: { timestamp?: string | null; signature?: string | null },
  secret: string,
  now = Date.now()
): { valid: true } | { valid: false; reason: string } {
  const ts = Number(headers.timestamp);
  if (!headers.timestamp || !Number.isFinite(ts)) return { valid: false, reason: 'Missing timestamp' };
  if (Math.abs(now / 1000 - ts) > MAX_AGE_SECONDS) return { valid: false, reason: 'Stale request' };
  if (!headers.signature) return { valid: false, reason: 'Missing signature' };
  const expected = hmacSha256(`${headers.timestamp}.${rawBody}`, secret);
  if (!timingSafeEqual(expected, headers.signature)) return { valid: false, reason: 'Invalid signature' };
  return { valid: true };
}

/** Markdown from the chat (links, bold, bullets) as plain text, for a CRM note. */
export function plainText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/** Who hears about a new website lead: its owner if one is configured, otherwise every super admin. */
async function resolveOwner(): Promise<string | null> {
  const email = normaliseEmail(process.env.WEBSITE_LEAD_OWNER_EMAIL);
  if (!email) return null;
  const owner = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' }, status: 'ACTIVE', deletedAt: null },
    select: { id: true },
  });
  return owner?.id ?? null;
}

/**
 * Shared with the website (lib/crm.ts in adminzootechx/framer), so leads work without
 * setting anything in Vercel. WEBSITE_LEAD_SECRET, if set, overrides it (set the website's
 * CRM_LEAD_SECRET to the same value). To rotate, change it here and in the website.
 */
const BUILT_IN_WEBSITE_LEAD_SECRET = "2d4cae538c6c641fed78f9dcc1810c0c0b93a2ceb6fcf8623bec3b024c655a1a";

export async function handleWebsiteLead(rawBody: string, headers: { timestamp?: string | null; signature?: string | null }): Promise<Result> {
  const secret = process.env.WEBSITE_LEAD_SECRET || BUILT_IN_WEBSITE_LEAD_SECRET;
  if (!secret) return { status: 503, body: { error: 'Website leads are not configured.' } };

  const check = verifyWebsiteSignature(rawBody, headers, secret);
  if (!check.valid) return { status: 401, body: { error: check.reason } };

  let json: unknown;
  try { json = JSON.parse(rawBody); } catch { return { status: 400, body: { error: 'Invalid JSON' } }; }
  const parsed = websiteLeadSchema.safeParse(json);
  if (!parsed.success) return { status: 400, body: { error: 'Invalid lead', issues: parsed.error.flatten().fieldErrors } };
  const d = parsed.data;

  const externalId = `website-chat:${d.id}`;
  const already = await prisma.lead.findUnique({ where: { externalId }, select: { id: true } });
  if (already) return { status: 200, body: { ok: true, id: already.id, duplicate: true } };

  const dedupeEmail = normaliseEmail(d.email);
  const dedupePhone = normalisePhoneDigits(d.phone);
  const needs = d.services?.length ? d.services.join(', ') : null;
  const requirement = [needs ? `Needs: ${needs}` : null, d.message || null].filter(Boolean).join('\n') || null;
  const note = [
    'Enquiry from the website chatbot',
    needs ? `Needs: ${needs}` : null,
    d.message ? `Their note: ${d.message}` : null,
  ].filter(Boolean).join('\n');

  const existing = await prisma.lead.findFirst({
    where: {
      deletedAt: null,
      OR: [...(dedupeEmail ? [{ dedupeEmail }] : []), ...(dedupePhone ? [{ dedupePhone }] : [])],
    },
    select: { id: true, name: true, ownerId: true },
  });

  if (existing) {
    // Same person again: log the new enquiry on their lead and nudge whoever owns it.
    await prisma.activity.create({
      data: { leadId: existing.id, type: 'note', body: note, metadata: { source: 'website-chat', websiteLeadId: d.id } },
    });
    await notify({
      type: 'LEAD_SYNCED',
      title: 'Returning lead from the website chat',
      body: `${existing.name} asked again via the chatbot`,
      linkUrl: `/leads/${existing.id}`,
      ...(existing.ownerId ? { alsoUserIds: [existing.ownerId] } : { roles: ['SUPER_ADMIN'] }),
    });
    return { status: 200, body: { ok: true, id: existing.id, existing: true } };
  }

  const ownerId = await resolveOwner();
  let lead;
  try {
    lead = await prisma.lead.create({
      data: {
        name: d.name,
        email: d.email || null,
        phone: d.phone || null,
        dedupeEmail,
        dedupePhone,
        source: 'WEBSITE',
        sourceDetail: 'Website chatbot',
        status: 'NEW',
        requirement,
        ownerId,
        externalId,
        activities: { create: { type: 'note', body: note, metadata: { source: 'website-chat', websiteLeadId: d.id } } },
      },
      select: { id: true, name: true },
    });
  } catch (err) {
    // Two deliveries of the same lead racing each other: the unique externalId lets only one win.
    if ((err as { code?: string }).code === 'P2002') {
      const winner = await prisma.lead.findUnique({ where: { externalId }, select: { id: true } });
      if (winner) return { status: 200, body: { ok: true, id: winner.id, duplicate: true } };
    }
    throw err;
  }

  await audit({
    action: 'lead.create', entity: 'lead', entityId: lead.id,
    summary: `Website chatbot created lead ${lead.name}`,
    metadata: { source: 'website-chat', websiteLeadId: d.id },
  });

  await notify({
    type: 'LEAD_SYNCED',
    title: 'New lead from the website chat',
    body: `${lead.name} · ${d.email || d.phone}${requirement ? ` — ${requirement.replace(/\n/g, ' · ').slice(0, 120)}` : ''}`,
    linkUrl: `/leads/${lead.id}`,
    // Sales staff only see leads they own, so an unassigned lead goes to the admins to hand out.
    ...(ownerId ? { alsoUserIds: [ownerId], roles: ['SUPER_ADMIN'] } : { roles: ['SUPER_ADMIN'] }),
  });

  return { status: 201, body: { ok: true, id: lead.id } };
}
