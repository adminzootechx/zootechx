import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { can } from '@/lib/rbac';
import { prisma } from '@/lib/db';
import { notify } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

/**
 * Hourly time-log reminder.
 *
 * The browser asks about one hour of its own local day (`date`, `hour`),
 * because entries store the hour as the person sees it on their clock.
 */
function parse(req: Request): { date: Date; hour: number } | null {
  const url = new URL(req.url);
  const date = url.searchParams.get('date') ?? '';
  const hour = Number(url.searchParams.get('hour'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  const d = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : { date: d, hour };
}

const label = (h: number) => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;

/** Is the given hour still missing from the signed-in user's timesheet? */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!can(user, 'timesheet', 'create')) return NextResponse.json({ due: false });

  const q = parse(req);
  if (!q) return NextResponse.json({ error: 'Bad request' }, { status: 400 });

  const entries = await prisma.timesheetEntry.findMany({
    where: { userId: user.id, date: q.date },
    select: { startHour: true, hours: true },
  });
  const covered = entries.some((e) => q.hour >= e.startHour && q.hour < e.startHour + Math.max(1, Math.ceil(Number(e.hours))));
  return NextResponse.json({ due: !covered, label: label(q.hour) });
}

/** The popup was ignored: keep the reminder in the user's own notifications. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!can(user, 'timesheet', 'create')) return NextResponse.json({ ok: true });

  const q = parse(req);
  if (!q) return NextResponse.json({ error: 'Bad request' }, { status: 400 });

  const body = `You haven't logged ${label(q.hour)} yet.`;
  // One notification per hour, however many tabs are open.
  const exists = await prisma.notification.findFirst({
    where: { userId: user.id, title: 'Time log reminder', body, createdAt: { gte: new Date(Date.now() - 20 * 3_600_000) } },
    select: { id: true },
  });
  if (!exists) {
    await notify({ type: 'SYSTEM', title: 'Time log reminder', body, linkUrl: '/timesheet', alsoUserIds: [user.id] });
  }
  return NextResponse.json({ ok: true });
}
