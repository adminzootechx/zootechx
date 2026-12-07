import { describe, expect, it } from 'vitest';
import { parseSowText } from '@/lib/sow/parse';
import { cleanInline, toBlocks } from '@/lib/sow/format';

const CHATGPT = `## Sample: Scope of Document

---

## 1. Scope of Document
This defines the **functional** requirements.

## 2. Scope Included
| Module | Description |
|---|---|
| **Employee Management** | Add, update and view records. |
| Attendance | Track daily attendance. |

### Roles
| Role | Can approve | Notes |
| - | :-: | - |
| Admin | Yes | All |

## 3. Timeline
* Phase one
---
## 4. Approval
Sign below.`;

describe('pasted ChatGPT text', () => {
  const parsed = parseSowText(CHATGPT);

  it('keeps Markdown symbols out of the title and headings', () => {
    expect(parsed.title).toBe('Sample: Scope of Document');
    expect(parsed.sections.map((s) => s.title)).toEqual([
      'Scope of Document', 'Scope Included', 'Timeline', 'Approval',
    ]);
  });

  it('reads several tables of any width in one section', () => {
    const tables = toBlocks(parsed.sections[1]).filter((b) => b.kind === 'table');
    expect(tables).toEqual([
      {
        kind: 'table',
        header: ['Module', 'Description'],
        rows: [
          ['Employee Management', 'Add, update and view records.'],
          ['Attendance', 'Track daily attendance.'],
        ],
      },
      { kind: 'table', header: ['Role', 'Can approve', 'Notes'], rows: [['Admin', 'Yes', 'All']] },
    ]);
  });

  it('cleans the body and drops dividers', () => {
    const text = JSON.stringify(parsed.sections.map((s) => toBlocks(s)));
    expect(text).not.toMatch(/##|\*\*|---|\|/);
    expect(text).toContain('functional requirements');
  });

  it('reads tab-separated and borderless tables', () => {
    expect(toBlocks({ body: ['Item\tCost', 'Bot\t100'] })[0]).toMatchObject({ kind: 'table' });
    expect(toBlocks({ body: ['A | B', '---|---', '1 | 2'] })[0])
      .toEqual({ kind: 'table', header: ['A', 'B'], rows: [['1', '2']] });
  });

  it('leaves ordinary text alone', () => {
    for (const text of ['C# and F#', 'Priority #1', '2 * 3 * 4', 'the user_id_field', 'Rate * hours', 'Yes | No']) {
      expect(cleanInline(text)).toBe(text);
    }
    expect(toBlocks({ body: ['Yes | No'] })).toEqual([{ kind: 'para', text: 'Yes | No' }]);
  });
});
