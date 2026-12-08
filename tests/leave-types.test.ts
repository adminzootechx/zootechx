import { describe, expect, it } from 'vitest';
import { APPLY_LEAVE_TYPES, LEAVE_TYPES } from '@/lib/attendance';

describe('leave types', () => {
  it('offers only Casual, Sick and Half day for new requests', () => {
    expect(APPLY_LEAVE_TYPES).toEqual(['CASUAL', 'SICK', 'HALF_DAY']);
  });

  it('still labels older Earned and Unpaid requests', () => {
    expect(LEAVE_TYPES.EARNED).toBe('Earned leave');
    expect(LEAVE_TYPES.UNPAID).toBe('Unpaid leave');
    expect(LEAVE_TYPES.HALF_DAY).toBe('Half day');
  });
});
