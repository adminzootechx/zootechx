import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Clock, ExternalLink, GitBranch, Users } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePagePermission } from '@/lib/session';
import { scopeFilter, can } from '@/lib/rbac';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
import { Progress } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { formatMoney } from '@/lib/billing/money';
import { formatDate } from '@/lib/utils';
import { cleanInline } from '@/lib/sow/format';
import { MilestoneControls } from './milestone-controls';
import { AddMilestoneButton, EditProjectButton, MilestoneActions } from './edit-project';
import { PROJECT_TEAM_ROLES } from '@/lib/project-edit';
import { DeleteRecordButton } from '@/components/delete-record-button';
import { projectDeleteBlock } from '@/lib/delete-rules';

export const metadata: Metadata = { title: 'Project' };

export default async function ProjectDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission('project', 'read');
  const { id } = await params;

  const project = await prisma.project.findFirst({
    where: { id, ...scopeFilter(user, 'project') },
    include: {
      client: { select: { id: true, name: true } },
      _count: { select: { invoices: true } },
      sow: { select: { id: true, number: true, title: true } },
      leadDev: { select: { name: true } },
      members: { include: { user: { select: { id: true, name: true } } } },
      milestones: { orderBy: { position: 'asc' } },
      progressLogs: {
        orderBy: { logDate: 'desc' },
        take: 10,
        include: { author: { select: { name: true } } },
      },
      invoices: { select: { id: true, number: true, total: true, currency: true, status: true } },
      tasks: { where: { status: { notIn: ['DONE', 'CANCELLED'] } }, include: { assignee: { select: { name: true } } } },
    },
  });

  if (!project) notFound();

  const canUpdateMilestone = can(user, 'milestone', 'update');
  const canCreateMilestone = can(user, 'milestone', 'create');
  const canEdit = can(user, 'project', 'create');
  // Current members are listed too, so saving never drops someone unnoticed.
  const staff = canEdit
    ? await prisma.user.findMany({
        where: {
          OR: [
            { role: { in: PROJECT_TEAM_ROLES }, status: 'ACTIVE', deletedAt: null },
            { id: { in: project.members.map((m) => m.userId) } },
          ],
        },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      })
    : [];
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');
  const finished = ['COMPLETED', 'APPROVED'];
  const milestonesDone = project.milestones.filter((m) => finished.includes(m.status)).length;
  const nextMilestone = project.milestones.find((m) => !finished.includes(m.status));
  const totalHours = project.progressLogs.reduce((a, l) => a + Number(l.hoursSpent), 0);

  return (
    <>
      <Button variant="ghost" size="sm" className="-ml-2 mb-3" asChild>
        <Link href="/projects">
          <ArrowLeft />
          Projects
        </Link>
      </Button>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{project.name}</h1>
            <StatusBadge status={project.status} />
            <StatusBadge status={project.priority} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {project.code} ·{' '}
            <Link href={`/clients/${project.client.id}`} className="hover:underline">
              {project.client.name}
            </Link>
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {canEdit && (
            <EditProjectButton
              id={project.id}
              staff={staff}
              values={{
                name: project.name,
                description: project.description ?? '',
                status: project.status,
                priority: project.priority,
                leadDevId: project.leadDevId ?? '',
                startDate: day(project.startDate),
                targetEndDate: day(project.targetEndDate),
                budgetHours: project.budgetHours ? String(Number(project.budgetHours)) : '',
                memberIds: project.members.map((m) => m.userId),
              }}
            />
          )}
          {user.role === 'SUPER_ADMIN' && !projectDeleteBlock({ invoices: project._count.invoices }) && (
            <DeleteRecordButton
              kind="project" id={project.id} label={project.code} backTo="/projects"
              note="Its milestones, tasks, issues and daily logs are deleted with it. Logged hours and expenses stay."
            />
          )}
          {project.stagingUrl && (
            <Button variant="outline" size="sm" asChild>
              <a href={project.stagingUrl} target="_blank" rel="noreferrer">
                <ExternalLink />
                Staging
              </a>
            </Button>
          )}
          {project.repoUrl && (
            <Button variant="outline" size="sm" asChild>
              <a href={project.repoUrl} target="_blank" rel="noreferrer">
                <GitBranch />
                Repo
              </a>
            </Button>
          )}
        </div>
      </div>

      {/* The five things people open this page to check, before any detail. */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Status">
          <StatusBadge status={project.status} />
          <p className="mt-2 text-xs text-muted-foreground">
            {project.targetEndDate ? `Target ${formatDate(project.targetEndDate)}` : 'No target date'}
          </p>
        </Summary>
        <Summary label="Progress">
          <p className="text-2xl font-semibold tabular">{project.progressPct}%</p>
          <Progress value={project.progressPct} className="mt-2 h-2" />
        </Summary>
        <Summary label="Milestones">
          <p className="text-2xl font-semibold tabular">
            {project.milestones.length ? `${milestonesDone} of ${project.milestones.length}` : 'None'}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {!project.milestones.length
              ? 'No milestones added yet'
              : nextMilestone ? `Next: ${nextMilestone.title}` : 'All completed'}
          </p>
        </Summary>
        <Summary label="Team">
          <p className="text-2xl font-semibold tabular">{project.members.length}</p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {project.members.map((m) => m.user.name).join(', ') || 'No members assigned'}
          </p>
        </Summary>
      </div>

      <dl className="mb-5 grid grid-cols-2 gap-4 rounded-xl border bg-card p-4 text-sm sm:grid-cols-4">
        <Stat label="Started" value={project.startDate ? formatDate(project.startDate) : '—'} />
        <Stat label="Lead developer" value={project.leadDev?.name ?? '—'} />
        <Stat label="Budget" value={project.budgetHours ? `${Number(project.budgetHours)} h` : '—'} />
        <Stat label="Logged (recent)" value={`${totalHours.toFixed(1)} h`} />
      </dl>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="text-base">Milestones</CardTitle>
              {canCreateMilestone && <AddMilestoneButton projectId={project.id} />}
            </CardHeader>
            <CardContent className="pt-0">
              {project.milestones.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No milestones yet.</p>
              ) : (
                <ul className="divide-y">
                  {project.milestones.map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{m.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {m.dueDate ? `Due ${formatDate(m.dueDate)}` : 'No due date'}
                          {m.billableAmount ? ` · ${formatMoney(m.billableAmount.toString(), 'INR')} billable` : ''}
                          {m.clientVisible ? '' : ' · internal only'}
                        </p>
                      </div>
                      {canUpdateMilestone ? (
                        <MilestoneControls id={m.id} status={m.status} />
                      ) : (
                        <StatusBadge status={m.status} />
                      )}
                      {canCreateMilestone && (
                        <div className="flex items-center">
                          <MilestoneActions
                            projectId={project.id}
                            milestone={{
                              id: m.id, title: m.title, clientVisible: m.clientVisible,
                              dueDate: m.dueDate ? m.dueDate.toISOString().slice(0, 10) : '',
                            }}
                          />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Clock className="h-4 w-4" />
                Recent updates
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              {project.progressLogs.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No updates logged yet.</p>
              ) : (
                <ul className="divide-y">
                  {project.progressLogs.map((log) => (
                    <li key={log.id} className="py-3">
                      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-medium">{log.author.name}</span>
                        <Badge variant="muted">{Number(log.hoursSpent)} h</Badge>
                        {log.clientVisible && <Badge variant="success">Shared with client</Badge>}
                        <span className="ml-auto text-xs text-muted-foreground">{formatDate(log.logDate)}</span>
                      </div>
                      <p className="whitespace-pre-line break-words text-sm">{log.summary}</p>
                      {log.blockers && (
                        <p className="mt-1 text-xs text-destructive">Blocked: {log.blockers}</p>
                      )}
                      {log.nextSteps && (
                        <p className="mt-1 text-xs text-muted-foreground">Next: {log.nextSteps}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="h-4 w-4" />
                Team
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 pt-0 text-sm">
              {project.members.map((m) => (
                <div key={m.id} className="flex items-center justify-between">
                  <span>{m.user.name}</span>
                  <Badge variant="muted">{m.roleLabel}</Badge>
                </div>
              ))}
              {project.members.length === 0 && (
                <p className="text-muted-foreground">No members assigned.</p>
              )}
            </CardContent>
          </Card>

          {project.sow && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Statement of work</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <Link href={`/sows/${project.sow.id}`} className="text-sm hover:underline">
                  {project.sow.number} — {cleanInline(project.sow.title)}
                </Link>
              </CardContent>
            </Card>
          )}

          {project.tasks.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Open tasks</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-0 text-sm">
                {project.tasks.map((t) => (
                  <div key={t.id} className="flex items-start justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    <StatusBadge status={t.priority} />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {project.invoices.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Invoices</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-0">
                {project.invoices.map((inv) => (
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

function Summary({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {children}
      </CardContent>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
