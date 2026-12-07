/**
 * Rules for editing a proposal. Pure, so they can be tested and so the page and
 * the server action cannot disagree.
 */
import type { ParsedSection } from './parse';

/** A signed proposal is the record of what was agreed. It never changes. */
export function isSowEditable(sow: { status: string; signature?: unknown }): boolean {
  return sow.status !== 'SIGNED' && !sow.signature;
}

/**
 * The text to put in the editor: the original paste when there is one,
 * otherwise the sections written out with numbered headings.
 */
export function editorText(
  sourceText: string | null | undefined,
  sections: ParsedSection[]
): string {
  if (sourceText?.trim()) return normaliseText(sourceText);
  return sections
    .map((s, i) => [`${s.number ?? i + 1}. ${s.title}`, ...s.body].join('\n'))
    .join('\n\n');
}

export const normaliseText = (text: string) => text.replace(/\r\n?/g, '\n');

/** The summary column the proposal list and client portal read. */
export function scopeFrom(sections: ParsedSection[], title: string): string {
  const scopeSection = sections.find((s) => /scope|introduction/i.test(s.title));
  return (scopeSection?.body.join('\n') || sections[0]?.body.join('\n') || title).slice(0, 8000);
}
