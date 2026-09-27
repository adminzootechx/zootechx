import Link from 'next/link';
import { AlertTriangle, CalendarDays, CheckCircle2, Users } from 'lucide-react';
import { StatCard } from '@/components/dashboard/stat-card';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { getMarketingDashboard } from '@/lib/queries/dashboard';

type Data = Awaited<ReturnType<typeof getMarketingDashboard>>;

const readable = (day: string, today: string) =>
  day === today
    ? 'Today'
    : new Date(`${day}T12:00:00Z`).toLocaleDateString('en-IN', {
        weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
      });

/** A marketer's own calendar, summarised. The calendar itself is the real screen. */
export function MarketingDashboard({ data }: { data: Data }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Planned this week"
          value={String(data.thisWeek)}
          icon={CalendarDays}
          hint="On your calendar, next 7 days"
        />
        <StatCard
          label="Overdue"
          value={String(data.overdue)}
          icon={AlertTriangle}
          tone={data.overdue > 0 ? 'destructive' : 'success'}
          hint={data.overdue > 0 ? 'Past their date, not ticked off' : 'Nothing slipped'}
        />
        <StatCard
          label="Done this month"
          value={String(data.doneThisMonth)}
          icon={CheckCircle2}
          tone="success"
        />
        <StatCard
          label="Leads from ads"
          value={String(data.syncedLeads)}
          icon={Users}
          hint="Meta, Google and LinkedIn"
        />
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="text-base">Coming up</CardTitle>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/todo/marketing">Open calendar</Link>
          </Button>
        </CardHeader>
        <CardContent className="pt-0">
          {data.upcoming.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-muted-foreground">Nothing planned yet.</p>
              <Button variant="outline" size="sm" className="mt-3" asChild>
                <Link href="/todo/marketing">Plan your week</Link>
              </Button>
            </div>
          ) : (
            <ul className="divide-y">
              {data.upcoming.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/todo/marketing?month=${t.day.slice(0, 7)}`}
                    className="flex items-center gap-3 py-2.5 hover:bg-accent/40"
                  >
                    <span
                      className={cn(
                        'w-24 shrink-0 text-xs tabular-nums',
                        t.day === data.today ? 'font-semibold text-foreground' : 'text-muted-foreground'
                      )}
                    >
                      {readable(t.day, data.today)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
