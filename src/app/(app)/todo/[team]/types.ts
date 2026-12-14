import type { Channel, Stage } from '@/lib/content';

export interface TodoItem {
  id: string;
  title: string;
  /** Calendar day, YYYY-MM-DD, or null when undated. */
  day: string | null;
  done: boolean;
  assignee: { id: string; name: string } | null;
  /** Who wrote it, when that was someone other than its owner. */
  addedBy: string | null;
  /** Whether this person may edit or delete it, not just tick it off. */
  canRewrite: boolean;
}

export interface Person {
  id: string;
  name: string;
}

/** A to-do on the Marketing calendar, with what a post needs on top. */
export interface PostItem extends TodoItem {
  channels: Channel[];
  format: string;
  /** "HH:MM", or empty. */
  time: string;
  notes: string;
  stage: Stage;
}
