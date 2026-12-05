import { describe, expect, it } from 'vitest';

import type { Brief } from './brief-library';
import { briefPicks, topPosts } from './inspiration';
import { addDays, dayKey, sunday } from './v2-format';
import type { V2Post } from './v2-posts';

const NOW = new Date(2026, 11, 3);
const stats = { views: 0, likes: 0, saves: 0, comments: 0, shares: 0 };

function post(id: string, over: Partial<V2Post>): V2Post {
  return { id, assignmentId: id, briefId: null, libraryBriefId: null, title: id, creatorId: 'a', creatorName: 'A', state: 'Posted', date: addDays(NOW, -20), format: 'Reel', type: null, views: 0, tiktok: stats, instagram: stats, postUrl: null, signups: 0, salesCents: 0, earnedCents: 0, mediaPath: null, mediaFormat: 'video', ...over };
}

function brief(id: string, over: Partial<Brief> = {}): Brief {
  return { id, type: 'Talking Head', kind: 'Guided', title: id, notes: '', link: '', by: '', ts: 0, audio: null, clips: null, g: null, lt: null, from: null, caption: '', tags: [], ...over } as Brief;
}

describe('topPosts', () => {
  it('ranks by views gained this week, not by all time views', () => {
    const inWeek = dayKey(sunday(NOW));
    const old = post('old', { views: 90000, daily: { [dayKey(addDays(NOW, -20))]: { views: 90000, instagramViews: 0, salesCents: 0 } } });
    const hot = post('hot', { views: 5000, daily: { [inWeek]: { views: 5000, instagramViews: 0, salesCents: 0 } } });
    const top = topPosts([old, hot], 1, NOW);
    expect(top.map((t) => t.post.id)).toEqual(['hot']);
    expect(top[0].views).toBe(5000);
  });

  it('fills a quiet week from the most viewed posts of all time', () => {
    const top = topPosts([post('a', { views: 10 }), post('b', { views: 30 }), post('draft', { views: 99, state: 'Waiting' })], 3, NOW);
    expect(top.map((t) => t.post.id)).toEqual(['b', 'a']);
  });
});

describe('briefPicks', () => {
  it('puts briefs the creator has not made first, then by views, and leaves out outline twins', () => {
    const briefs = [brief('made'), brief('big'), brief('small'), brief('twin', { kind: 'Outline', from: 'big' })];
    const posts = [post('1', { libraryBriefId: 'made', creatorId: 'me', views: 900 }), post('2', { libraryBriefId: 'big', views: 500 }), post('3', { libraryBriefId: 'small', views: 20 })];
    expect(briefPicks(briefs, posts, 'me', 4).map((p) => p.brief.id)).toEqual(['big', 'small', 'made']);
  });
});
