/**
 * Turn the lines of a pasted proposal into what should be shown.
 *
 * Text copied from ChatGPT and similar tools is Markdown. This reads it at
 * display time, so the stored wording (which a signature is hashed over) is
 * never rewritten and proposals created earlier come out clean too.
 *
 * Pure and dependency-free: the PDF, the web pages and the paste preview all
 * use it, so they cannot disagree about what the document says.
 */
import type { ParsedSection } from './parse';

export type Block =
  | { kind: 'para' | 'bullet' | 'heading'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] };

/** "---", "***", "___": a divider in Markdown, noise on a page. */
export const isRule = (line: string) => /^\s*([-*_])(\s*\1){2,}\s*$/.test(line);

/** Strip Markdown marks from one piece of text, leaving ordinary text alone. */
export function cleanInline(value: string): string {
  return value
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/\s+#{2,6}\s*$/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)')
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '$1')
    .replace(/(?<![\w])__(?=\S)(.+?)(?<=\S)__(?![\w])/g, '$1')
    .replace(/(?<![\w*])\*(?![\s*])([^*]+?)(?<![\s*])\*(?![\w*])/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>])/g, '$1')
    .trim();
}

const isPipeRow = (line: string) => /^\|.*\|$/.test(line.trim()) && line.trim().length > 1;
const isTabRow = (line: string) => line.includes('\t');
const isSeparator = (cells: string[]) => cells.every((c) => /^:?-+:?$/.test(c.replace(/\s/g, '')));

/** True for a line that belongs to a pasted table, so it is never a heading. */
export const isTableLine = (line: string) => isPipeRow(line) || isTabRow(line);

function cellsOf(line: string): string[] {
  if (isTabRow(line) && !isPipeRow(line)) return line.split('\t').map(cleanInline);
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => cleanInline(c.trim()));
}

/**
 * How many lines from `start` form a table, and its rows. Recognises piped
 * rows, "a | b" over a "---|---" line, and tab-separated rows.
 */
function readTable(lines: string[], start: number): { used: number; rows: string[][] } | null {
  const first = lines[start];
  const next = lines[start + 1] ?? '';
  const loose = first.includes('|') && next.includes('|') && next.includes('-')
    && isSeparator(cellsOf(next));

  let test: (line: string) => boolean;
  if (isPipeRow(first)) test = isPipeRow;
  else if (loose) test = (l) => l.includes('|');
  else if (isTabRow(first)) test = isTabRow;
  else return null;

  let end = start;
  while (end < lines.length && test(lines[end])) end += 1;
  if (end - start < 2) return null;

  const rows = lines.slice(start, end).map(cellsOf).filter((cells) => !isSeparator(cells));
  return rows.length ? { used: end - start, rows } : null;
}

export function toBlocks(section: Pick<ParsedSection, 'body' | 'table'>): Block[] {
  const blocks: Block[] = [];
  const lines = section.body;
  // Lines already shown in the price table are not repeated as text above it.
  const priced = section.table?.rows ?? [];
  const inPriceTable = (line: string) =>
    priced.some(([label, cost]) => line.startsWith(label) && line.endsWith(cost));

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    if (!raw.trim() || isRule(raw) || inPriceTable(raw)) continue;

    const table = readTable(lines, i);
    if (table) {
      const width = Math.max(...table.rows.map((r) => r.length));
      const [header, ...rows] = table.rows.map((r) =>
        Array.from({ length: width }, (_, c) => r[c] ?? ''));
      blocks.push({ kind: 'table', header, rows });
      i += table.used - 1;
      continue;
    }

    if (/^\s*#{1,6}\s+/.test(raw)) blocks.push({ kind: 'heading', text: cleanInline(raw) });
    else if (raw.startsWith('• ')) blocks.push({ kind: 'bullet', text: cleanInline(raw.slice(2)) });
    else blocks.push({ kind: 'para', text: cleanInline(raw) });
  }

  return blocks;
}

/** Relative column widths: wider for wordier columns, within sensible limits. */
export function columnWeights(table: { header: string[]; rows: string[][] }): number[] {
  return table.header.map((heading, c) => {
    const longest = Math.max(heading.length, ...table.rows.map((r) => r[c]?.length ?? 0));
    return Math.min(Math.max(longest, 8), 40);
  });
}
