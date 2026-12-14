import type { TaskStatus } from '@prisma/client';

/**
 * What the Marketing calendar knows about a post.
 *
 * Platforms and formats are plain strings checked against these lists rather
 * than database enums, so adding one later is a one-line change with no
 * migration.
 */
export const CHANNELS = {
  instagram: { label: 'Instagram', color: '#d62976', formats: ['Post', 'Reel', 'Story', 'Carousel', 'Live'] },
  tiktok: { label: 'TikTok', color: '#111111', formats: ['Video', 'Story', 'Carousel', 'Live'] },
  facebook: { label: 'Facebook', color: '#1877f2', formats: ['Post', 'Reel', 'Story', 'Event', 'Live'] },
  youtube: { label: 'YouTube', color: '#e62117', formats: ['Video', 'Short', 'Live'] },
  linkedin: { label: 'LinkedIn', color: '#0a66c2', formats: ['Post', 'Carousel', 'Article', 'Video'] },
  x: { label: 'X', color: '#27272a', formats: ['Post', 'Thread', 'Video'] },
  whatsapp: { label: 'WhatsApp', color: '#128c4b', formats: ['Broadcast', 'Status'] },
  email: { label: 'Email', color: '#b45309', formats: ['Newsletter', 'Campaign'] },
  blog: { label: 'Blog', color: '#0f766e', formats: ['Article', 'Case study'] },
  ads: { label: 'Ads', color: '#7c3aed', formats: ['Campaign', 'Image ad', 'Video ad'] },
} as const satisfies Record<string, { label: string; color: string; formats: readonly string[] }>;

export type Channel = keyof typeof CHANNELS;
export const CHANNEL_KEYS = Object.keys(CHANNELS) as [Channel, ...Channel[]];

export function isChannel(value: string): value is Channel {
  return Object.hasOwn(CHANNELS, value);
}

/** Formats on offer for a set of platforms, each listed once. */
export function formatsFor(channels: readonly Channel[]): string[] {
  return [...new Set(channels.flatMap((c) => [...CHANNELS[c].formats]))];
}

/** The name a post gets when nobody typed one: "Instagram Reel", "TikTok + X post". */
export function defaultTitle(channels: readonly Channel[], format: string, noun = 'post'): string {
  if (channels.length === 0) return '';
  return `${channels.map((c) => CHANNELS[c].label).join(' + ')} ${format || noun}`;
}

/**
 * Where a post stands. These are the task statuses that already existed, so
 * the dashboards and the tick on the old calendar keep meaning the same thing.
 */
export const STAGES = {
  TODO: { label: 'Planned', dot: 'bg-slate-400' },
  IN_PROGRESS: { label: 'Creating', dot: 'bg-amber-500' },
  REVIEW: { label: 'In review', dot: 'bg-violet-500' },
  DONE: { label: 'Done', dot: 'bg-emerald-500' },
} as const satisfies Partial<Record<TaskStatus, { label: string; dot: string }>>;

export type Stage = keyof typeof STAGES;
export const STAGE_KEYS = Object.keys(STAGES) as [Stage, ...Stage[]];

/** A status the calendar has no stage for (Blocked) still needs doing. */
export function stageOf(status: TaskStatus): Stage {
  return Object.hasOwn(STAGES, status) ? (status as Stage) : 'TODO';
}

/** "18:30" as "6:30 pm". */
export function timeLabel(time: string): string {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}
