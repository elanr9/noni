import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: vi.fn() }));

import { EMPTY_LEGAL, addressLine, ageOn, birthInputFromIso, formatBirthInput, legalStepError, parseBirthInput } from './legal';

const today = new Date(2026, 10, 28);

describe('birth date input', () => {
  it('adds the slashes as digits are typed', () => {
    expect(formatBirthInput('1')).toBe('1');
    expect(formatBirthInput('0115')).toBe('01/15');
    expect(formatBirthInput('01152000')).toBe('01/15/2000');
    expect(formatBirthInput('01/15/20009')).toBe('01/15/2000');
  });
  it('reads only real dates', () => {
    expect(parseBirthInput('01/15/2000')).toBe('2000-01-15');
    expect(parseBirthInput('02/30/2000')).toBeNull();
    expect(parseBirthInput('13/01/2000')).toBeNull();
    expect(parseBirthInput('01/15/1850')).toBeNull();
    expect(parseBirthInput('1/15/2000')).toBeNull();
  });
  it('round trips', () => {
    expect(birthInputFromIso('2000-01-15')).toBe('01/15/2000');
  });
});

describe('age', () => {
  it('turns 18 on the birthday, not before', () => {
    expect(ageOn('2008-11-28', today)).toBe(18);
    expect(ageOn('2008-11-29', today)).toBe(17);
  });
});

describe('legalStepError', () => {
  const ok = { ...EMPTY_LEGAL, firstName: 'Ana', lastName: 'Diaz', dateOfBirth: '2000-01-15', country: 'US', line1: '1100 Congress Ave', city: 'Austin', region: 'tx', postalCode: '78701' };
  it('passes a complete US creator', () => {
    for (const step of ['name', 'birth', 'country', 'address'] as const) expect(legalStepError(step, ok, today)).toBeNull();
  });
  it('needs both names', () => {
    expect(legalStepError('name', { ...ok, lastName: ' ' }, today)).not.toBeNull();
  });
  it('turns away under 18', () => {
    expect(legalStepError('birth', { ...ok, dateOfBirth: '2008-11-29' }, today)).toBe('You must be 18 or older');
  });
  it('checks US state and ZIP', () => {
    expect(legalStepError('address', { ...ok, region: 'ZZ' }, today)).not.toBeNull();
    expect(legalStepError('address', { ...ok, postalCode: '7870' }, today)).not.toBeNull();
    expect(legalStepError('address', { ...ok, postalCode: '78701-1234' }, today)).toBeNull();
  });
  it('does not ask a state or ZIP outside the US', () => {
    expect(legalStepError('address', { ...ok, country: 'GB', region: '', postalCode: '' }, today)).toBeNull();
  });
});

describe('addressLine', () => {
  it('joins what is there', () => {
    expect(addressLine({ ...EMPTY_LEGAL, line1: '1100 Congress Ave', line2: 'Apt 1', city: 'Austin', region: 'tx', postalCode: '78701' })).toBe('1100 Congress Ave, Apt 1, Austin, TX 78701');
  });
});
