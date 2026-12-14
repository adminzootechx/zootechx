import {
  Facebook, Instagram, Linkedin, ListTodo, Mail, Megaphone, MessageCircle, Newspaper, Youtube, type LucideIcon,
} from 'lucide-react';
import { CHANNELS, type Channel } from '@/lib/content';
import { cn } from '@/lib/utils';

const ICONS: Partial<Record<Channel, LucideIcon>> = {
  instagram: Instagram, facebook: Facebook, youtube: Youtube, linkedin: Linkedin,
  whatsapp: MessageCircle, email: Mail, blog: Newspaper, ads: Megaphone,
};

/** The icon set has no mark for these two, so they are drawn here. */
const PATHS: Partial<Record<Channel, string>> = {
  tiktok: 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z',
  x: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z',
};

const SIZES = {
  sm: ['h-[18px] w-[18px] rounded-[5px]', 'h-2.5 w-2.5'],
  md: ['h-6 w-6 rounded-md', 'h-3.5 w-3.5'],
  lg: ['h-9 w-9 rounded-xl', 'h-[18px] w-[18px]'],
} as const;

/** A platform's badge. Without a platform it is an ordinary calendar task. */
export function ChannelIcon({
  channel, size = 'sm', className,
}: {
  channel?: Channel;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const [box, glyph] = SIZES[size];
  if (!channel) {
    return (
      <span className={cn('flex shrink-0 items-center justify-center bg-muted text-muted-foreground', box, className)}>
        <ListTodo className={glyph} aria-hidden />
      </span>
    );
  }

  const Icon = ICONS[channel];
  return (
    <span
      title={CHANNELS[channel].label}
      className={cn('flex shrink-0 items-center justify-center text-white ring-1 ring-white/10', box, className)}
      style={{
        background: channel === 'instagram'
          ? 'linear-gradient(45deg, #f58529, #dd2a7b 55%, #8134af)'
          : CHANNELS[channel].color,
      }}
    >
      {Icon
        ? <Icon className={glyph} aria-hidden />
        : <svg viewBox="0 0 24 24" fill="currentColor" className={glyph} aria-hidden><path d={PATHS[channel]} /></svg>}
    </span>
  );
}
