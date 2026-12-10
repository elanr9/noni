import { describe, it } from 'jsr:@std/testing@1/bdd';
import { expect } from 'jsr:@std/expect@1';

import { parseTikTokPage, tiktokPagePost } from './scrapeSocial.ts';

const page = (item: unknown) =>
  `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: item } } } })}</script></html>`;

describe('a TikTok read from its own page', () => {
  it('reads a video with its figures, its subtitles and what its link asks for', () => {
    const item = parseTikTokPage(page({
      desc: 'how to get recruited #soccer', createTime: '1768875544',
      video: { duration: 91, playAddr: 'https://v16.tiktok.com/v.mp4', cover: 'https://p.tiktokcdn.com/c.jpg', subtitleInfos: [{ LanguageCodeName: 'spa-ES', Format: 'webvtt', Source: 'MT', Url: 'https://s/es' }, { LanguageCodeName: 'eng-US', Format: 'webvtt', Source: 'ASR', Url: 'https://s/en' }] },
      author: { uniqueId: 'jon' }, authorStats: { followerCount: 30700 }, music: { title: 'original sound', original: true },
      stats: { playCount: 17900, diggCount: 1090, commentCount: 7, shareCount: 57, collectCount: '383' }, challenges: [{ title: 'soccer' }],
    }));
    expect(item).not.toBeNull();
    const post = tiktokPagePost(item!, 'tt_chain_token=abc');
    expect(post.format).toBe('video');
    expect(post.media_url).toBe('https://v16.tiktok.com/v.mp4');
    expect(post.media_headers?.Cookie).toBe('tt_chain_token=abc');
    expect(post.transcript_url).toBe('https://s/en');
    expect(post.meta).toMatchObject({ author: 'jon', author_followers: 30700, duration_ms: 91000, views: 17900, saves: 383, hashtags: ['soccer'], sound_original: true });
    expect(post.meta?.posted_at).toBe('2026-01-20T02:19:04.000Z');
  });

  it('reads a slideshow as its pictures, with no video', () => {
    const post = tiktokPagePost(parseTikTokPage(page({ desc: 'x', imagePost: { images: [{ imageURL: { urlList: ['https://p/1.jpg'] } }, { imageURL: { urlList: ['https://p/2.jpg'] } }] } }))!, '');
    expect(post.format).toBe('photo_carousel');
    expect(post.image_urls).toEqual(['https://p/1.jpg', 'https://p/2.jpg']);
    expect(post.media_url).toBeNull();
    expect(post.media_headers).toBeUndefined();
  });

  it('says nothing for a page that does not carry the post', () => {
    expect(parseTikTokPage('<html>verify you are human</html>')).toBeNull();
    expect(parseTikTokPage(page({}))).toBeNull();
  });
});
