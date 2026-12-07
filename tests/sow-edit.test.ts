import { describe, expect, it } from 'vitest';
import { editorText, isSowEditable } from '@/lib/sow/edit';
import { parseSowText } from '@/lib/sow/parse';

describe('editing a proposal', () => {
  it('is allowed until it is signed', () => {
    for (const status of ['DRAFT', 'SENT', 'VIEWED', 'REVOKED', 'EXPIRED', 'REJECTED']) {
      expect(isSowEditable({ status })).toBe(true);
    }
    expect(isSowEditable({ status: 'SIGNED' })).toBe(false);
    expect(isSowEditable({ status: 'DRAFT', signature: { id: 's' } })).toBe(false);
  });

  it('writes structured proposals back out so they read in again', () => {
    const sections = [
      { number: null, title: 'Scope of Work', body: ['Build the app.'] },
      { number: null, title: 'Deliverables', body: ['• Source code'] },
    ];
    const parsed = parseSowText(editorText(null, sections));
    expect(parsed.sections.map((s) => [s.title, s.body])).toEqual(
      sections.map((s) => [s.title, s.body])
    );
  });

  it('prefers the original paste', () => {
    expect(editorText('## A\r\ntext', [])).toBe('## A\ntext');
  });
});
