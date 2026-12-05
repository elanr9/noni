import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn(), setItem: vi.fn() },
}));

import {
  destinationForProfile,
  hasCompanyFlag,
  isManagerSetupCompleteFlag,
  isSetupCompleteFlag,
  MANAGER_SETUP_COMPLETE_KEY,
  SETUP_COMPLETE_KEY,
  withCompanyFlag,
  type Profile,
} from './profile';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

describe('per-company setup flags', () => {
  it('is complete only in the company it was marked for', () => {
    const answers = withCompanyFlag(null, SETUP_COMPLETE_KEY, A);
    expect(isSetupCompleteFlag(answers, A)).toBe(true);
    expect(isSetupCompleteFlag(answers, B)).toBe(false);
  });

  it('does not trust the old person-wide flag', () => {
    const answers = { setup_complete: true, manager_setup_complete: true };
    expect(isSetupCompleteFlag(answers, A)).toBe(false);
    expect(isManagerSetupCompleteFlag(answers, A)).toBe(false);
  });

  it('keeps other answers and other companies when a company is added', () => {
    const first = withCompanyFlag({ warmup_tutorial_seen: true }, SETUP_COMPLETE_KEY, A);
    const both = withCompanyFlag(first, SETUP_COMPLETE_KEY, B);
    expect(both.warmup_tutorial_seen).toBe(true);
    expect(isSetupCompleteFlag(both, A)).toBe(true);
    expect(isSetupCompleteFlag(both, B)).toBe(true);
    expect(isManagerSetupCompleteFlag(both, A)).toBe(false);
  });

  it('is false with no company or malformed answers', () => {
    expect(hasCompanyFlag(null, SETUP_COMPLETE_KEY, A)).toBe(false);
    expect(hasCompanyFlag({ [SETUP_COMPLETE_KEY]: true }, SETUP_COMPLETE_KEY, A)).toBe(false);
    expect(hasCompanyFlag({ [SETUP_COMPLETE_KEY]: [A] }, SETUP_COMPLETE_KEY, A)).toBe(false);
    expect(hasCompanyFlag(withCompanyFlag(null, SETUP_COMPLETE_KEY, A), SETUP_COMPLETE_KEY, null)).toBe(false);
  });
});

describe('destinationForProfile for a manager in several companies', () => {
  const manager = (companyId: string) =>
    ({
      id: 'u1',
      role: 'campaign_manager',
      can_create: false,
      onboarded: true,
      active_company_id: companyId,
      onboarding_answers: withCompanyFlag(null, MANAGER_SETUP_COMPLETE_KEY, A),
    }) as unknown as Profile;

  it('skips the checklist where it is done and shows it in a new company', () => {
    expect(destinationForProfile(manager(A), true, 'admin')).toBe('/(admin)/(tabs)/analytics');
    expect(destinationForProfile(manager(B), true, 'admin')).toBe('/(admin)/(tabs)/setup');
  });
});

describe('destinationForProfile with no company', () => {
  const who = (role: string, can_create: boolean, onboarded = true) =>
    ({ id: 'u1', role, can_create, onboarded, active_company_id: null, onboarding_answers: null }) as unknown as Profile;

  it('never opens the manager side', () => {
    expect(destinationForProfile(who('admin', true), true, 'admin')).toBe('/platform-admin');
    expect(destinationForProfile(who('campaign_manager', false), true, 'admin')).toBe('/(auth)/invite-required');
    expect(destinationForProfile(who('company_admin', false), true, 'admin')).toBe('/(auth)/invite-required');
  });

  it('sends anyone who creates to the creator side', () => {
    expect(destinationForProfile(who('creator', false), true, 'creator')).toBe('/(creator)/(tabs)');
    expect(destinationForProfile(who('campaign_manager', true), true, 'admin')).toBe('/(creator)/(tabs)');
  });

  it('sends a new account to the chat', () => {
    expect(destinationForProfile(null, true, null)).toBe('/(auth)/get-started');
  });
});

describe('destinationForProfile for a profile that is not finished', () => {
  const C = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const who = (role: string) =>
    ({ id: 'u1', role, can_create: false, onboarded: false, active_company_id: C, onboarding_answers: null }) as unknown as Profile;

  it('sends a creator to the Get Started chat, never the old onboarding screens', () => {
    expect(destinationForProfile(who('creator'), true, 'creator')).toBe('/(auth)/get-started');
    expect(destinationForProfile(who('creator'), true, null)).toBe('/(auth)/get-started');
  });

  it('keeps the manager tour for a manager', () => {
    expect(destinationForProfile(who('campaign_manager'), true, 'admin')).toBe('/(onboarding)');
  });
});
