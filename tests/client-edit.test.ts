import { describe, expect, it } from 'vitest';
import { clientChanges } from '@/lib/client-edit';

describe('saving an edited client', () => {
  it('clears what was cleared, including the state name', () => {
    expect(clientChanges({ phone: '  ', stateCode: '' })).toMatchObject({
      phone: null, stateCode: null, stateName: null,
    });
  });

  it('moves the state name with the state code', () => {
    expect(clientChanges({ stateCode: '27' })).toMatchObject({ stateName: 'Maharashtra' });
  });

  it('leaves alone what the form did not send', () => {
    expect(clientChanges({ city: 'Pune' })).toEqual({ city: 'Pune' });
  });

  it('upper-cases tax numbers and never blanks the country', () => {
    expect(clientChanges({ gstin: '27aabcx1234m1z5', country: '' })).toMatchObject({
      gstin: '27AABCX1234M1Z5', country: 'India',
    });
  });
});
