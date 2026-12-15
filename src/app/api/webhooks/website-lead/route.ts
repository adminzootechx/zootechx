import { NextResponse, type NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { handleWebsiteLead } from '@/lib/webhooks/website-lead';

export const runtime = 'nodejs';

/**
 * Receives leads from the ZootechX website chatbot. Public (under
 * /api/webhooks), but every delivery must carry a valid HMAC signature —
 * see src/lib/webhooks/website-lead.ts.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (rawBody.length > 50_000) return NextResponse.json({ error: 'Too large' }, { status: 413 });
  try {
    const result = await handleWebsiteLead(rawBody, {
      timestamp: req.headers.get('x-zx-timestamp'),
      signature: req.headers.get('x-zx-signature'),
    });
    if (result.status < 300) revalidatePath('/leads');
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error('[website-lead] failed:', err);
    return NextResponse.json({ error: 'Could not save the lead.' }, { status: 500 });
  }
}
