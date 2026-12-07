import { stateNameFromCode } from '@/lib/billing/gst';

const OPTIONAL_TEXT = [
  'legalName', 'gstin', 'pan', 'phone', 'website', 'addressLine1', 'addressLine2',
  'city', 'stateCode', 'postalCode', 'notes',
] as const;

type Edit = Partial<Record<(typeof OPTIONAL_TEXT)[number], string>> & { country?: string };

/**
 * Turn an edit form into what gets saved. A box that was cleared must clear
 * the stored value, and the state's name has to move with its code. Fields the
 * form did not send are left alone.
 */
export function clientChanges<T extends Edit>(edit: T) {
  const changes: Record<string, unknown> = { ...edit };

  for (const key of OPTIONAL_TEXT) {
    const value = edit[key];
    if (value !== undefined) changes[key] = value.trim() || null;
  }
  for (const key of ['gstin', 'pan'] as const) {
    const value = changes[key];
    if (typeof value === 'string') changes[key] = value.toUpperCase();
  }
  if (edit.country !== undefined) changes.country = edit.country.trim() || 'India';
  if (edit.stateCode !== undefined) {
    changes.stateName = stateNameFromCode(changes.stateCode as string | null);
  }

  return changes as Omit<T, keyof Edit> & Record<string, string | null | undefined>;
}
