import { describe, expect, it } from 'vitest';

import { displayNameFromIdea, emptyNiche, suggestAccountNames, usernameFromIdea } from './company-copy';

describe('company name ideas', () => {
  it('puts the first name in front of an idea', () => {
    expect(usernameFromIdea('.collegerecruiting', 'Elan')).toBe('elan.collegerecruiting');
    expect(usernameFromIdea('.d1recruit', 'Elan')).toBe('elan.d1recruit');
    expect(usernameFromIdea('d1recruit', 'Elan')).toBe('elan.d1recruit');
    expect(usernameFromIdea('_d1', 'Elan')).toBe('elan_d1');
  });

  it('puts the first name where "name" is at either end', () => {
    expect(usernameFromIdea('recruitingwithname', 'Elan')).toBe('recruitingwithelan');
    expect(usernameFromIdea('name.recruits', 'Elan')).toBe('elan.recruits');
    expect(usernameFromIdea('@RecruitingWithName', 'Elan')).toBe('recruitingwithelan');
  });

  it('leaves "name" inside a word alone', () => {
    expect(usernameFromIdea('tournament', 'Elan')).toBe('elan.tournament');
  });

  it('gives nothing for an empty idea', () => {
    expect(usernameFromIdea('  ', 'Elan')).toBe('');
    expect(usernameFromIdea('.', 'Elan')).toBe('');
  });

  it('fills the profile name', () => {
    expect(displayNameFromIdea('name | College Recruiting', 'Elan')).toBe('Elan | College Recruiting');
    expect(displayNameFromIdea('College Recruiting', 'Elan')).toBe('Elan | College Recruiting');
    expect(displayNameFromIdea('', 'Elan')).toBe('');
  });

  it("uses only the company's ideas when it has any", () => {
    const got = suggestAccountNames('Elan Romo', emptyNiche('Inkbound', 'inkbound'), { usernames: ['.collegerecruiting', '.d1recruit', 'recruitingwithname'], displayName: 'name | College Recruiting' });
    expect(got.usernames).toEqual(['elan.collegerecruiting', 'elan.d1recruit', 'recruitingwithelan']);
    expect(got.displayNames).toEqual(['Elan | College Recruiting']);
  });

  it('falls back to its own ideas when the company has none', () => {
    const got = suggestAccountNames('Elan Romo', emptyNiche('Inkbound', 'inkbound'), { usernames: [], displayName: '' });
    expect(got.usernames[0]).toBe('elan.inkbound');
  });
});
