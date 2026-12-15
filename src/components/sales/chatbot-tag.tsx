import { Bot } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Leads the website chatbot created carry this prefix on Lead.externalId (see src/lib/webhooks/website-lead.ts). */
export const isChatbotLead = (lead: { externalId?: string | null }) => Boolean(lead.externalId?.startsWith('website-chat:'));

/**
 * Marks a lead as coming from the website chatbot. Uses the app's sand highlight
 * colour (same as the active nav item). Icon only by default so it stays small
 * next to a name; pass `label` where there is room to spell it out.
 */
export function ChatbotTag({ label = false, className }: { label?: boolean; className?: string }) {
  return (
    <span
      title="Lead from the website chatbot"
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1 rounded-full bg-highlight text-highlight-foreground',
        label ? 'px-2 py-0.5 text-xs font-medium' : 'h-[18px] w-[18px]',
        className
      )}
    >
      <Bot className={label ? 'h-3.5 w-3.5' : 'h-3 w-3'} aria-hidden />
      {label ? 'Chatbot' : <span className="sr-only">From chatbot</span>}
    </span>
  );
}
