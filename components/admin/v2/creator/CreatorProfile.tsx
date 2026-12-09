// The profile a creator made, as a manager reads it: the same page the creator
// sees on their own phone (photo, name, bio, interests, their accounts, their
// figures once something is live, their videos, their campaigns) with nothing
// to edit. One page: the videos take whatever height is left.
import { useState, type ReactNode } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { countryLabel, languageLabel, nicheLabel, socialAccounts, totalFollowers, type MarketCreator } from '../../../../lib/marketplace';
import type { CreatorExtras } from '../../../../lib/marketplace-api';
import { openVideo } from '../../../../lib/open-video';
import { fmt } from '../../../../lib/v2-format';
import { isVideoLink } from '../../../../lib/video-thumb';
import { color, radius, shadow, space } from '../../../../theme/v2';
import { VideoTile } from '../../../creator/v2/profile/VideoTile';
import { money } from '../analytics/series';
import { PostTile, RATIO } from './PostGrid';
import type { V2Post } from '../../../../lib/v2-posts';
import { SocialMark } from '../../../shared/SocialMark';
import { Avatar, Icon, Press, Skeleton, tap } from '../../../v2';

export interface CreatorProfileProps {
  name: string;
  photo: string | null;
  /** undefined while it loads, null when they have filled nothing in. */
  resume: MarketCreator | null | undefined;
  /** Their other accounts and every campaign they are in or were in. undefined while it loads, null when the server could not say. */
  extras?: CreatorExtras | null;
  /** What they have made for this company. */
  posts: number;
  views: number;
  onPosts?: () => void;
  bottomInset: number;
  /** The accounts they post on for this company: shown, and linked, even when their profile leaves one out. */
  campaign?: { tiktok?: string | null; instagram?: string | null } | null;
  /** What this company has paid them; null hides it (the creator's own page). */
  paidCents?: number | null;
  /** Under the account links: their week of posts against what the campaign asks for. */
  activity?: ReactNode;
  /** Their live posts for this company, newest first: they take the bottom of the page, paged. Without any, their profile videos do. */
  postList?: V2Post[];
  onPost?: (p: V2Post) => void;
}

const AVATAR = 96;

function open(url: string) {
  tap();
  void Linking.openURL(url).catch(() => undefined);
}


function Figure({ v, label, onPress }: { v: string | number; label: string; onPress?: () => void }) {
  const body = (
    <>
      <Text style={styles.figure}>{v}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </>
  );
  return onPress ? (
    <Press accessibilityRole="button" accessibilityLabel={`${v} ${label}`} onPress={onPress} style={styles.figureCell}>
      {body}
    </Press>
  ) : (
    <View style={styles.figureCell}>{body}</View>
  );
}

export function CreatorProfile({ name, photo, resume: c, extras, posts, views, onPosts, bottomInset, campaign = null, paidCents = null, activity, postList = [], onPost }: CreatorProfileProps) {
  const [page, setPage] = useState(0);
  // The videos are as tall as the room the page has left for them.
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const onRoom = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setRoom((cur) => (cur && Math.abs(cur.w - w) < 1 && Math.abs(cur.h - h) < 1 ? cur : { w, h }));
  };

  const own = socialAccounts(c ? { ...c, linkedin: extras?.linkedin, x: extras?.x } : null);
  // The campaign's own TikTok and Instagram come first and always link, whatever the profile says.
  const posting = (['tiktok', 'instagram'] as const)
    .map((key) => {
      const handle = campaign?.[key];
      if (!handle) return null;
      const had = own.find((a) => a.key === key && a.handle.replace(/^@/, '').toLowerCase() === handle.toLowerCase());
      return { key, name: key === 'tiktok' ? 'TikTok' : 'Instagram', handle, followers: had?.followers ?? null, url: key === 'tiktok' ? `https://www.tiktok.com/@${handle}` : `https://www.instagram.com/${handle}` };
    })
    .filter((a): a is NonNullable<typeof a> => !!a);
  const accounts = [...posting, ...own.filter((a) => !posting.some((p) => p.key === a.key && p.handle.toLowerCase() === a.handle.replace(/^@/, '').toLowerCase()))];
  const followers = totalFollowers(accounts) ?? (c?.followers && c.followers > 0 ? c.followers : null);
  const place = [c?.location, c?.country && c.country !== 'US' ? countryLabel(c.country) : null].filter(Boolean).join(', ');
  const facts = [place, c && c.age !== null ? String(c.age) : null, (c?.languages ?? []).slice(0, 3).map(languageLabel).join(', ')].filter(Boolean).join(' · ');
  const bio = c?.bio?.trim() || null;
  const niches = c?.niches ?? [];
  const videos = (c?.portfolio ?? []).map((v) => v.url).filter(isVideoLink).slice(0, 3);

  return (
    // One page. It only scrolls on a phone too short to hold it.
    <ScrollView bounces={false} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingTop: 8, paddingBottom: Math.max(bottomInset, 20) }}>
      <View style={{ alignItems: 'center' }}>
        <View style={styles.photo}>
          <Avatar name={name} photo={photo} size={AVATAR} ring={false} />
        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.name}>
          {name}
        </Text>
        {facts ? (
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={styles.facts}>
            {facts}
          </Text>
        ) : null}
        {bio ? (
          <Text numberOfLines={3} style={styles.bio}>
            {bio}
          </Text>
        ) : null}
        {niches.length > 0 ? (
          <View style={styles.niches}>
            {niches.map((n) => (
              <View key={n} style={styles.niche}>
                <Text style={styles.nicheLabel}>{nicheLabel(n)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {c === undefined ? (
        <Skeleton h={120} style={{ marginTop: 20, marginBottom: 0 }} />
      ) : (
        <Animated.View entering={FadeIn.duration(200)} style={{ flex: 1 }}>
          {accounts.length > 0 ? (
            // Every account in sight at once, no sliding: two to a row, or all on one row when they fit.
            <View style={styles.rail}>
                {accounts.map((a) => (
                  <Press key={a.key} accessibilityRole="link" accessibilityLabel={`${a.name}, ${a.handle}`} onPress={() => open(a.url)} style={[styles.account, accounts.length > 2 ? { flexBasis: '45%' } : null]}>
                    <SocialMark k={a.key} size={32} />
                    <View style={{ flexShrink: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={styles.accountHandle}>
                        {a.key === 'linkedin' ? a.handle : `@${a.handle}`}
                      </Text>
                      {a.followers ? <Text numberOfLines={1} style={styles.accountSub}>{`${fmt(a.followers)} followers`}</Text> : null}
                    </View>
                  </Press>
                ))}
            </View>
          ) : null}

          {activity}

          {/* A creator with nothing made yet gets no row of zeros. */}
          {posts > 0 || (paidCents ?? 0) > 0 ? (
            <View style={styles.figures}>
              {followers !== null ? <Figure v={fmt(followers)} label="Followers" /> : null}
              <Figure v={fmt(views)} label="Views" />
              <Figure v={fmt(posts)} label={posts === 1 ? 'Post' : 'Posts'} onPress={onPosts} />
              {paidCents != null ? <Figure v={money(paidCents)} label="Paid out" /> : null}
            </View>
          ) : null}

          <View onLayout={onRoom} style={[styles.videos, videos.length === 0 && postList.length === 0 ? { minHeight: 0 } : null]}>
            {room && postList.length > 0
              ? (() => {
                  // As many rows of three as the room holds, a page at a time: the page never scrolls.
                  const head = 32;
                  const colW = (room.w - 16) / 3;
                  const fitW = Math.min(colW, (room.h - head) / RATIO);
                  const rows = Math.max(1, Math.floor((room.h - head + 8) / (fitW * RATIO + 8)));
                  const per = rows * 3;
                  const pages = Math.max(1, Math.ceil(postList.length / per));
                  const at = Math.min(page, pages - 1);
                  const shown = postList.slice(at * per, at * per + per);
                  return (
                    <View>
                      <View style={styles.postsHead}>
                        <Text style={styles.postsTitle}>Posts</Text>
                        {pages > 1 ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Press accessibilityRole="button" accessibilityLabel="Previous posts" disabled={at === 0} onPress={() => setPage(at - 1)} hitSlop={8} style={at === 0 ? { opacity: 0.3 } : null}>
                              <Icon name="chevron_left" size={22} color={color.ink} />
                            </Press>
                            <Text style={styles.pageText}>
                              {at + 1} of {pages}
                            </Text>
                            <Press accessibilityRole="button" accessibilityLabel="More posts" disabled={at >= pages - 1} onPress={() => setPage(at + 1)} hitSlop={8} style={at >= pages - 1 ? { opacity: 0.3 } : null}>
                              <Icon name="chevron_right" size={22} color={color.ink} />
                            </Press>
                          </View>
                        ) : null}
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {shown.map((p) => (
                          <PostTile key={p.id} p={p} width={fitW} corner={12} onPress={() => onPost?.(p)} />
                        ))}
                      </View>
                    </View>
                  );
                })()
              : room && videos.length > 0
              ? (() => {
                  const w = (room.w - 16) / 3;
                  const h = Math.min(room.h, (w * 16) / 9);
                  return (
                    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, height: h }}>
                      {videos.map((url) => (
                        <View key={url} style={{ width: w }}>
                          <VideoTile url={url} ratio={w / h} onPress={() => (tap(), void openVideo(url))} />
                        </View>
                      ))}
                    </View>
                  );
                })()
              : null}
          </View>

        </Animated.View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  photo: { padding: 4, borderRadius: radius.pill, backgroundColor: color.card, ...shadow.card },
  name: { marginTop: 10, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' },
  facts: { marginTop: 1, fontSize: 15, lineHeight: 20, fontWeight: '500', color: color.grey4, textAlign: 'center' },
  bio: { marginTop: 10, maxWidth: 330, fontSize: 16, lineHeight: 22, fontWeight: '400', color: color.ink, textAlign: 'center' },
  niches: { marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  niche: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: color.card, justifyContent: 'center' },
  nicheLabel: { fontSize: 14, lineHeight: 18, fontWeight: '600', color: color.ink },
  figures: { flexDirection: 'row', marginTop: 12, paddingVertical: 12, backgroundColor: color.card, borderRadius: 18, ...shadow.card },
  figureCell: { flex: 1, alignItems: 'center' },
  figure: { fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: -0.4, color: color.ink, fontVariant: ['tabular-nums'] },
  figureLabel: { fontSize: 13, lineHeight: 16, fontWeight: '500', color: color.grey4 },
  // A rail runs to the screen edges, keeps room for its tiles' shadows, and sits centred while everything fits.
  rail: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  account: { flexGrow: 1, flexBasis: 0, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, paddingLeft: 10, paddingRight: 12, backgroundColor: color.card, borderRadius: 18, ...shadow.card },
  accountHandle: { fontSize: 15, lineHeight: 19, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  accountSub: { fontSize: 12, lineHeight: 15, fontWeight: '500', color: color.grey4 },
  videos: { flex: 1, minHeight: 96, marginTop: 16, justifyContent: 'flex-start' },
  postsHead: { height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  postsTitle: { fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.2, color: color.ink },
  pageText: { fontSize: 13, fontWeight: '600', color: color.grey4, fontVariant: ['tabular-nums'] },
});
