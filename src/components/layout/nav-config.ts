import {
  Building2, CalendarDays, ClipboardList, CreditCard, FolderKanban, KeyRound,
  LayoutDashboard, ListChecks, ListTodo, Megaphone, PhoneCall, Receipt,
  ScrollIcon, ScrollText, Settings, UserCog, Users, Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Resource, Action } from '@/lib/rbac';

/**
 * Navigation.
 *
 * Grouped rather than flat: nineteen sidebar entries meant users had to
 * remember which of six headings held the page they wanted. Now there are
 * seven doors, and each one opens in the sidebar to show the pages inside.
 *
 * Every route keeps its original URL — the grouping is presentation only, so
 * existing links and bookmarks still work.
 */

export interface NavChild {
  label: string;
  href: string;
  icon: LucideIcon;
  permission: [Resource, Action];
  /** Shown under the tab strip to explain what this page is for. */
  hint?: string;
}

export interface NavGroup {
  label: string;
  icon: LucideIcon;
  /** Pages inside the group. A group with one child renders no tab strip. */
  children: NavChild[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Dashboard',
    icon: LayoutDashboard,
    children: [
      { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, permission: ['dashboard', 'read'] },
    ],
  },
  {
    label: 'Sales',
    icon: Users,
    children: [
      { label: 'Leads', href: '/leads', icon: Users, permission: ['lead', 'read'],
        hint: 'People who might buy from you' },
      { label: 'Follow-ups', href: '/follow-ups', icon: PhoneCall, permission: ['followup', 'read'],
        hint: 'Calls and emails you owe someone' },
      { label: 'Clients', href: '/clients', icon: Building2, permission: ['client', 'read'],
        hint: 'Companies you invoice' },
      { label: 'Proposals', href: '/sows', icon: ScrollText, permission: ['sow', 'read'],
        hint: 'Scope and price, sent for signature' },
      // Each To-do opens on the same permission as its section's first page,
      // so it never makes a section appear for someone who cannot see it.
      { label: 'To-do', href: '/todo/sales', icon: ListTodo, permission: ['lead', 'read'],
        hint: 'What you are working on in sales' },
    ],
  },
  {
    label: 'Software',
    icon: FolderKanban,
    children: [
      { label: 'Projects', href: '/projects', icon: FolderKanban, permission: ['project', 'read'],
        hint: 'Work you are building for clients' },
      { label: 'Daily logs', href: '/progress-logs', icon: ClipboardList, permission: ['progresslog', 'read'],
        hint: 'What each person did today' },
      { label: 'To-do', href: '/todo/software', icon: ListTodo, permission: ['project', 'read'],
        hint: 'What you are working on in software' },
    ],
  },
  {
    label: 'Money',
    icon: Receipt,
    children: [
      { label: 'Invoices', href: '/invoices', icon: Receipt, permission: ['invoice', 'read'],
        hint: 'What you have billed' },
      { label: 'Payments', href: '/payments', icon: CreditCard, permission: ['payment', 'read'],
        hint: 'What has actually come in' },
      { label: 'Expenses', href: '/expenses', icon: Wallet, permission: ['expense', 'read'],
        hint: 'What you have spent' },
      { label: 'To-do', href: '/todo/money', icon: ListTodo, permission: ['invoice', 'read'],
        hint: 'What you are working on in money' },
    ],
  },
  {
    label: 'Marketing',
    icon: Megaphone,
    children: [
      { label: 'Calendar', href: '/todo/marketing', icon: CalendarDays, permission: ['campaign', 'read'],
        hint: 'The marketing team’s work, day by day' },
    ],
  },
  {
    label: 'My tasks',
    icon: ListChecks,
    children: [
      { label: 'My tasks', href: '/tasks', icon: ListChecks, permission: ['task', 'read'] },
    ],
  },
  {
    label: 'Admin',
    icon: Settings,
    children: [
      { label: 'Team', href: '/team', icon: UserCog, permission: ['user', 'read'],
        hint: 'Who can sign in, and what they can see' },
      { label: 'Vault', href: '/vault', icon: KeyRound, permission: ['credential', 'read'],
        hint: 'Shared logins and keys, encrypted' },
      { label: 'Activity log', href: '/audit', icon: ScrollIcon, permission: ['audit', 'read'],
        hint: 'Every change, and who made it' },
      { label: 'Settings', href: '/settings', icon: Settings, permission: ['settings', 'read'],
        hint: 'Company details and invoice defaults' },
    ],
  },
];

/** Role-specific dashboard titles, matching the spec's named workspaces. */
export const DASHBOARD_TITLES: Record<string, { title: string; subtitle: string }> = {
  SUPER_ADMIN: { title: 'Command Centre', subtitle: 'Full operational view across every department' },
  SUB_ADMIN: { title: 'Operations Desk', subtitle: 'Day-to-day delivery, billing and team throughput' },
  SALES: { title: 'Sales Radar', subtitle: 'Your pipeline, follow-ups and conversions' },
  DEVELOPER: { title: 'Dev Pulse', subtitle: 'Your projects, to-dos and delivery status' },
  MARKETING: { title: 'Marketing Overview', subtitle: 'Your calendar: what is planned, what is late, what got done' },
  CLIENT: { title: 'Client Portal', subtitle: 'Your projects, documents and invoices' },
};
