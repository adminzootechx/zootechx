import {
  CalendarCheck, CalendarDays, Clock, CalendarOff, ClipboardList, FolderKanban, KeyRound,
  LayoutDashboard, ListTodo, Megaphone, PhoneCall, Receipt,
  ScrollIcon, ScrollText, Settings, SlidersHorizontal, UserCog, Users, Wallet,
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
  /**
   * Pages that share this one entry and are switched between on the page
   * itself. The entry shows if any is permitted, and opens the first that is.
   */
  pages?: Array<{ label: string; href: string; permission: [Resource, Action] }>;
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
      { label: 'Leads & Clients', href: '/leads', icon: Users, permission: ['lead', 'read'],
        hint: 'People who might buy from you, and companies you invoice',
        pages: [
          { label: 'Leads', href: '/leads', permission: ['lead', 'read'] },
          { label: 'Clients', href: '/clients', permission: ['client', 'read'] },
        ] },
      { label: 'Follow-ups', href: '/follow-ups', icon: PhoneCall, permission: ['followup', 'read'],
        hint: 'Calls and emails you owe someone' },
      { label: 'Proposals', href: '/sows', icon: ScrollText, permission: ['sow', 'read'],
        hint: 'Scope and price, sent for signature' },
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
    ],
  },
  {
    label: 'Money',
    icon: Receipt,
    children: [
      { label: 'Invoices', href: '/invoices', icon: Receipt, permission: ['invoice', 'read'],
        hint: 'What you have billed' },
      { label: 'Expenses', href: '/expenses', icon: Wallet, permission: ['expense', 'read'],
        hint: 'What you have spent' },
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
    label: 'Attendance',
    icon: CalendarCheck,
    children: [
      { label: 'Attendance', href: '/attendance', icon: CalendarCheck, permission: ['attendance', 'read'],
        hint: 'Present and absent days, and leave' },
      { label: 'Leave', href: '/leave', icon: CalendarOff, permission: ['leave', 'read'],
        hint: 'Apply for leave and see its status' },
    ],
  },
  {
    label: 'To-do',
    icon: ListTodo,
    children: [
      { label: 'To-do', href: '/tasks', icon: ListTodo, permission: ['task', 'read'],
        hint: 'Everything on your list, project tasks included' },
      { label: 'Timesheet', href: '/timesheet', icon: Clock, permission: ['timesheet', 'read'],
        hint: 'Hours you worked, logged by the hour' },
    ],
  },
  {
    label: 'Admin',
    icon: Settings,
    children: [
      { label: 'Team', href: '/team', icon: UserCog, permission: ['user', 'read'],
        hint: 'Who can sign in, and what they can see' },
      { label: 'Activity log', href: '/audit', icon: ScrollIcon, permission: ['audit', 'read'],
        hint: 'Every change, and who made it' },
      { label: 'Settings', href: '/settings', icon: Settings, permission: ['settings', 'read'],
        hint: 'Company details and invoice defaults' },
      // `settings:update` is held by the Super Admin alone; the page checks the role too.
      { label: 'Admin panel', href: '/admin', icon: SlidersHorizontal, permission: ['settings', 'update'],
        hint: 'Which modules each role can use' },
    ],
  },
  {
    // Every member of staff has the vault; each sees only the secrets granted to them.
    label: 'Vault',
    icon: KeyRound,
    children: [
      { label: 'Vault', href: '/vault', icon: KeyRound, permission: ['credential', 'read'],
        hint: 'Shared logins and keys, encrypted' },
    ],
  },
];

/** Role-specific dashboard titles, matching the spec's named workspaces. */
export const DASHBOARD_TITLES: Record<string, { title: string }> = {
  SUPER_ADMIN: { title: 'Command Centre' },
  SALES: { title: 'Sales Radar' },
  DEVELOPER: { title: 'Dev Pulse' },
  MARKETING: { title: 'Marketing Overview' },
  ACCOUNTS: { title: 'Accounts' },
};
