import { NextResponse, type NextRequest } from 'next/server';
import { handlePaymentWebhook } from '@/lib/webhooks/handle-payment';

/**
 * What the demo checkout at /pay/[ref] posts to when "Pay" is pressed.
 *
 * It carries no signature — there is no gateway to sign it — so anyone who can
 * reach this route can mark an invoice paid. That is the point in development
 * and a hole anywhere else, so it answers only under `next dev`: refused in
 * production, the same line the email and WhatsApp mocks draw rather than
 * report a delivery that never happened.
 *
 * The demo checkout used to post to the Razorpay route with an
 * x-mock-provider header that nothing read, so every press failed signature
 * verification and the demo could never complete a payment.
 */
export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json(
      { error: 'The demo gateway does not take payments here.' },
      { status: 404 }
    );
  }

  const rawBody = await req.text();
  const headers = Object.fromEntries(req.headers.entries());
  const result = await handlePaymentWebhook('mock', rawBody, headers);
  return NextResponse.json(result.body, { status: result.status });
}
