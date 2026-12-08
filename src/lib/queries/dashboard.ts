import { Prisma, type TaskStatus } from '@prisma/client';
import { prisma } from '@/lib/db';
import { fiscalYearFor } from '@/lib/billing/fiscal-year';
import { inRupees, toMinor, toNumber } from '@/lib/billing/money';
import type { CurrentUser } from '@/lib/session';
import { dateToDay, dayToDate, shiftDay, todayInIndia } from '@/lib/todo';

/**
 * Dashboard aggregates.
 *
 * One query set per role, so each dashboard fetches only what it renders.
 * Money sums come back as Prisma Decimals and are converted through the paise
 * helpers rather than parseFloat.
 */

function sumDecimals(rows: Array<Record<string, unknown>>, field: string): number {
  return toNumber(rows.reduce((acc, row) => acc + toMinor(String(row[field] ?? '0')), 0n));
}

export async function getAdminDashboard() {
  const fy = fiscalYearFor();
  const now = new Date();

  const [
    invoiceAgg, , overdue, outstandingRows, leadCounts,
    activeProjects, openTodos, overdueFollowUps, expenseAgg,
    recentInvoices, pipelineRows, monthlyRows,
  ] = await Promise.all([
    // Rows, not a database sum: each invoice is turned into rupees at its own rate.
    prisma.invoice.findMany({
      where: { kind: 'TAX_INVOICE', issueDate: { gte: fy.start }, status: { not: 'CANCELLED' } },
      select: { total: true, amountPaid: true, fxRate: true },
    }),
    Promise.resolve(null),
    prisma.invoice.count({ where: { status: 'OVERDUE', kind: 'TAX_INVOICE' } }),
    prisma.invoice.findMany({
      where: { status: { in: ['SENT', 'PARTIALLY_PAID', 'OVERDUE'] }, kind: 'TAX_INVOICE' },
      select: { balanceDue: true, fxRate: true },
    }),
    prisma.lead.groupBy({ by: ['status'], where: { deletedAt: null }, _count: true }),
    prisma.project.count({ where: { status: { in: ['PLANNING', 'IN_PROGRESS', 'QA'] } } }),
    prisma.task.count({ where: { status: { notIn: ['DONE', 'CANCELLED'] } } }),
    prisma.followUp.count({ where: { status: 'PENDING', dueAt: { lt: now } } }),
    prisma.expense.aggregate({
      where: { expenseDate: { gte: fy.start }, status: { in: ['APPROVED', 'REIMBURSED'] } },
      _sum: { amount: true },
    }),
    prisma.invoice.findMany({
      where: { kind: 'TAX_INVOICE' },
      orderBy: { createdAt: 'desc' },
      take: 6,
      select: {
        id: true, number: true, clientName: true, total: true,
        currency: true, status: true, issueDate: true, dueDate: true,
      },
    }),
    prisma.lead.findMany({
      where: { deletedAt: null, status: { notIn: ['WON', 'LOST', 'DORMANT'] } },
      select: { estimatedValue: true },
    }),
    prisma.invoice.findMany({
      where: {
        kind: 'TAX_INVOICE',
        issueDate: { gte: new Date(now.getFullYear() - 1, now.getMonth(), 1) },
        status: { not: 'CANCELLED' },
      },
      select: { issueDate: true, total: true, amountPaid: true, fxRate: true },
    }),
  ]);

  const leadsByStatus = Object.fromEntries(leadCounts.map((l) => [l.status, l._count]));
  const totalLeads = leadCounts.reduce((a, l) => a + l._count, 0);
  const won = leadsByStatus.WON ?? 0;

  // Roll invoices into the last 12 months for the chart.
  const buckets = new Map<string, { invoiced: bigint; collected: bigint }>();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    buckets.set(`${d.getFullYear()}-${d.getMonth()}`, { invoiced: 0n, collected: 0n });
  }
  for (const row of monthlyRows) {
    const bucket = buckets.get(`${row.issueDate.getFullYear()}-${row.issueDate.getMonth()}`);
    if (!bucket) continue;
    bucket.invoiced += toMinor(inRupees(row.total, row.fxRate).toFixed(2));
    bucket.collected += toMinor(inRupees(row.amountPaid, row.fxRate).toFixed(2));
  }

  const revenueSeries = [...buckets.entries()].map(([key, v]) => {
    const [year, month] = key.split('-').map(Number);
    return {
      month: new Date(year, month, 1).toLocaleDateString('en-IN', { month: 'short' }),
      invoiced: toNumber(v.invoiced),
      collected: toNumber(v.collected),
    };
  });

  return {
    fyLabel: fy.label,
    invoicedFy: invoiceAgg.reduce((a, r) => a + inRupees(r.total, r.fxRate), 0),
    collectedFy: invoiceAgg.reduce((a, r) => a + inRupees(r.amountPaid, r.fxRate), 0),
    invoiceCount: invoiceAgg.length,
    outstanding: outstandingRows.reduce((a, r) => a + inRupees(r.balanceDue, r.fxRate), 0),
    overdueCount: overdue,
    expensesFy: Number(expenseAgg._sum.amount ?? 0),
    totalLeads,
    leadsByStatus,
    conversionRate: totalLeads > 0 ? (won / totalLeads) * 100 : 0,
    pipelineValue: sumDecimals(pipelineRows, 'estimatedValue'),
    activeProjects,
    openTodos,
    overdueFollowUps,
    recentInvoices: recentInvoices.map((i) => ({ ...i, total: i.total.toString() })),
    revenueSeries,
  };
}

export async function getSalesDashboard(user: CurrentUser) {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [byStatus, followUps, pipelineRows, wonThisMonth, recentLeads] = await Promise.all([
    prisma.lead.groupBy({
      by: ['status'],
      where: { ownerId: user.id, deletedAt: null },
      _count: true,
    }),
    prisma.followUp.findMany({
      where: { assigneeId: user.id, status: 'PENDING' },
      orderBy: { dueAt: 'asc' },
      take: 10,
      include: {
        lead: { select: { id: true, name: true, company: true } },
        client: { select: { id: true, name: true } },
      },
    }),
    prisma.lead.findMany({
      where: { ownerId: user.id, deletedAt: null, status: { notIn: ['WON', 'LOST', 'DORMANT'] } },
      select: { estimatedValue: true },
    }),
    prisma.lead.count({
      where: { ownerId: user.id, status: 'WON', convertedAt: { gte: startOfMonth } },
    }),
    prisma.lead.findMany({
      where: { ownerId: user.id, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      take: 8,
      select: {
        id: true, name: true, company: true, status: true,
        estimatedValue: true, currency: true, nextFollowUpAt: true,
      },
    }),
  ]);

  const counts = Object.fromEntries(byStatus.map((s) => [s.status, s._count]));
  const total = byStatus.reduce((a, s) => a + s._count, 0);

  return {
    total,
    counts,
    pipelineValue: sumDecimals(pipelineRows, 'estimatedValue'),
    overdueFollowUps: followUps.filter((f) => f.dueAt < now).length,
    followUps,
    wonThisMonth,
    conversionRate: total > 0 ? ((counts.WON ?? 0) / total) * 100 : 0,
    recentLeads: recentLeads.map((l) => ({
      ...l,
      estimatedValue: l.estimatedValue?.toString() ?? null,
    })),
  };
}

export async function getDeveloperDashboard(user: CurrentUser) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [projects, openTodos, tasks, loggedToday, weekHours] = await Promise.all([
    prisma.project.findMany({
      where: { members: { some: { userId: user.id } }, status: { notIn: ['CLOSED', 'CANCELLED'] } },
      orderBy: { targetEndDate: 'asc' },
      include: {
        client: { select: { name: true } },
        _count: { select: { milestones: true } },
      },
      take: 10,
    }),
    prisma.task.count({
      where: { assigneeId: user.id, status: { notIn: ['DONE', 'CANCELLED'] } },
    }),
    prisma.task.findMany({
      where: { assigneeId: user.id, status: { notIn: ['DONE', 'CANCELLED'] } },
      orderBy: [{ dueDate: 'asc' }],
      take: 10,
      include: { project: { select: { name: true } } },
    }),
    prisma.progressLog.findFirst({ where: { authorId: user.id, logDate: today } }),
    prisma.progressLog.aggregate({
      where: { authorId: user.id, logDate: { gte: new Date(today.getTime() - 7 * 86_400_000) } },
      _sum: { hoursSpent: true },
    }),
  ]);

  return {
    projects,
    openTodos,
    tasks,
    hasLoggedToday: Boolean(loggedToday),
    weekHours: Number(weekHours._sum.hoursSpent ?? 0),
    activeProjects: projects.length,
  };
}

/**
 * A marketer's own calendar at a glance. Private like the calendar itself:
 * this is their work, not the team's.
 */
export async function getMarketingDashboard(user: CurrentUser) {
  const today = todayInIndia();
  const pivot = dayToDate(today);
  const weekEnd = dayToDate(shiftDay(today, 6));
  const monthStart = new Date(`${today.slice(0, 7)}-01T00:00:00.000Z`);
  const open = { department: 'marketing', assigneeId: user.id, status: { notIn: ['DONE', 'CANCELLED'] as TaskStatus[] } };

  const [upcoming, thisWeek, overdue, doneThisMonth, syncedLeads] = await Promise.all([
    prisma.task.findMany({
      where: { ...open, dueDate: { gte: pivot } },
      orderBy: { dueDate: 'asc' },
      take: 8,
      select: { id: true, title: true, dueDate: true },
    }),
    prisma.task.count({ where: { ...open, dueDate: { gte: pivot, lte: weekEnd } } }),
    prisma.task.count({ where: { ...open, dueDate: { lt: pivot } } }),
    prisma.task.count({
      where: { department: 'marketing', assigneeId: user.id, status: 'DONE', completedAt: { gte: monthStart } },
    }),
    prisma.lead.count({ where: { source: { in: ['META_ADS', 'GOOGLE_ADS', 'LINKEDIN'] } } }),
  ]);

  return {
    upcoming: upcoming.map((t) => ({ id: t.id, title: t.title, day: dateToDay(t.dueDate!) })),
    thisWeek,
    overdue,
    doneThisMonth,
    syncedLeads,
    today,
  };
}

// ============================================================
// DEPARTMENT PANELS (Super Admin / Sub Admin)
// ============================================================

/**
 * Per-person workload for each department, for the admin dashboard.
 *
 * Aggregations are done with groupBy and then stitched in memory rather than
 * one query per person, so adding staff does not add queries.
 *
 * Each department also reports work that falls outside its own team — leads
 * owned by a non-sales user, projects with nobody assigned. Without that, work
 * can sit unnoticed simply because it is held by the wrong person.
 */
export async function getDepartmentPanels() {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Typed as Prisma filters rather than `as const`: Prisma expects mutable
  // arrays, and a readonly tuple will not satisfy it.
  const OPEN_LEAD: Prisma.EnumLeadStatusFilter = { notIn: ['WON', 'LOST', 'DORMANT'] };
  const LIVE_PROJECT: Prisma.EnumProjectStatusFilter = { notIn: ['CLOSED', 'CANCELLED'] };

  const [sales, developers, marketers] = await Promise.all([
    prisma.user.findMany({
      where: { role: 'SALES', deletedAt: null, status: 'ACTIVE' },
      select: { id: true, name: true }, orderBy: { name: 'asc' },
    }),
    prisma.user.findMany({
      where: { role: 'DEVELOPER', deletedAt: null, status: 'ACTIVE' },
      select: { id: true, name: true }, orderBy: { name: 'asc' },
    }),
    prisma.user.findMany({
      where: { role: 'MARKETING', deletedAt: null, status: 'ACTIVE' },
      select: { id: true, name: true }, orderBy: { name: 'asc' },
    }),
  ]);

  const salesIds = sales.map((u) => u.id);
  const devIds = developers.map((u) => u.id);

  const [
    openLeads, pipeline, overdueFollowUps, wonThisMonth, strayLeads,
    memberships, openTodos, weekHours, loggedToday, unstaffedProjects,
    marketingTodos,
  ] = await Promise.all([
    prisma.lead.groupBy({
      by: ['ownerId'], where: { deletedAt: null, status: OPEN_LEAD }, _count: true,
    }),
    prisma.lead.findMany({
      where: { deletedAt: null, status: OPEN_LEAD },
      select: { ownerId: true, estimatedValue: true },
    }),
    prisma.followUp.groupBy({
      by: ['assigneeId'], where: { status: 'PENDING', dueAt: { lt: now } }, _count: true,
    }),
    prisma.lead.groupBy({
      by: ['ownerId'], where: { status: 'WON', convertedAt: { gte: startOfMonth } }, _count: true,
    }),
    // Open leads held by someone who is not on the sales team, or nobody.
    prisma.lead.count({
      where: {
        deletedAt: null, status: OPEN_LEAD,
        OR: [{ ownerId: null }, { ownerId: { notIn: salesIds.length ? salesIds : ['__none__'] } }],
      },
    }),
    prisma.projectMember.findMany({
      where: { project: { status: LIVE_PROJECT } },
      select: { userId: true, project: { select: { name: true, progressPct: true } } },
    }),
    prisma.task.groupBy({
      by: ['assigneeId'], where: { status: { notIn: ['DONE', 'CANCELLED'] } }, _count: true,
    }),
    prisma.progressLog.groupBy({
      by: ['authorId'], where: { logDate: { gte: weekAgo } }, _sum: { hoursSpent: true },
    }),
    prisma.progressLog.findMany({
      where: { logDate: today }, select: { authorId: true },
    }),
    prisma.project.count({
      where: {
        status: LIVE_PROJECT,
        OR: [{ members: { none: {} } }, { members: { none: { userId: { in: devIds.length ? devIds : ['__none__'] } } } }],
      },
    }),
    prisma.task.findMany({
      where: { department: 'marketing', status: { not: 'CANCELLED' } },
      select: { assigneeId: true, status: true, dueDate: true, completedAt: true },
    }),
  ]);

  const count = (rows: Array<{ _count: number }>, key: string, id: string) =>
    rows.find((r) => (r as unknown as Record<string, unknown>)[key] === id)?._count ?? 0;

  const salesRows = sales.map((u) => {
    const value = pipeline
      .filter((l) => l.ownerId === u.id)
      .reduce((acc, l) => acc + toMinor(l.estimatedValue?.toString() ?? '0'), 0n);
    return {
      id: u.id,
      name: u.name,
      openLeads: count(openLeads, 'ownerId', u.id),
      pipelineValue: toNumber(value),
      overdue: count(overdueFollowUps, 'assigneeId', u.id),
      wonThisMonth: count(wonThisMonth, 'ownerId', u.id),
    };
  });

  const todayAuthors = new Set(loggedToday.map((l) => l.authorId));
  const devRows = developers.map((u) => {
    const mine = memberships.filter((m) => m.userId === u.id);
    return {
      id: u.id,
      name: u.name,
      projects: mine.length,
      projectNames: mine.map((m) => m.project.name),
      avgProgress: mine.length
        ? Math.round(mine.reduce((a, m) => a + m.project.progressPct, 0) / mine.length)
        : 0,
      openTodos: count(openTodos, 'assigneeId', u.id),
      weekHours: Number(weekHours.find((h) => h.authorId === u.id)?._sum.hoursSpent ?? 0),
      loggedToday: todayAuthors.has(u.id),
    };
  });

  // Calendar days are stored at 12:00 UTC, so comparing against today's
  // 12:00 UTC puts something due today in "planned", not "overdue".
  const pivot = dayToDate(todayInIndia());
  const monthStart = new Date(`${todayInIndia().slice(0, 7)}-01T00:00:00.000Z`);
  const marketingRows = marketers.map((u) => {
    const mine = marketingTodos.filter((t) => t.assigneeId === u.id);
    const open = mine.filter((t) => t.status !== 'DONE' && t.dueDate);
    return {
      id: u.id,
      name: u.name,
      planned: open.filter((t) => t.dueDate! >= pivot).length,
      overdue: open.filter((t) => t.dueDate! < pivot).length,
      doneThisMonth: mine.filter((t) => t.status === 'DONE' && t.completedAt && t.completedAt >= monthStart).length,
    };
  });

  return {
    sales: { rows: salesRows, strayLeads },
    software: { rows: devRows, unstaffedProjects },
    marketing: { rows: marketingRows },
  };
}
