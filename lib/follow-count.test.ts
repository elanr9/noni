import { describe, expect, it } from 'vitest';

import { instagramFollowing, tiktokFollowing } from './follow-count';

describe('following counts off a public profile page', () => {
  it('reads TikTok from the page data, the profile first', () => {
    expect(tiktokFollowing('..."stats":{"followerCount":120,"followingCount":23,"heart":9}... "followingCount":999')).toBe(23);
    expect(tiktokFollowing('<html>no numbers</html>')).toBeNull();
  });
  it('reads Instagram from the page description', () => {
    expect(instagramFollowing('<meta property="og:description" content="684M Followers, 184 Following, 8,669 Posts - See Instagram photos" />')).toBe(184);
    expect(instagramFollowing('<meta content="12 Followers, 1,204 Following, 0 Posts - x" name="description" />')).toBe(1204);
    expect(instagramFollowing('<meta content="12 Followers, 7.5K Following, 0 Posts" name="description" />')).toBe(7500);
    expect(instagramFollowing('<meta content="0 Followers, 0 Following, 0 Posts" name="description" />')).toBe(0);
    expect(instagramFollowing('<html>login</html>')).toBeNull();
  });
});
