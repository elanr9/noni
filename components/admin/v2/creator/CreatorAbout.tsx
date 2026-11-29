// Who this creator is, as a company reads it: their socials with followers,
// what they wrote about themselves, their experience and their best videos.
// Everything comes from the resume the creator filled in on Noni.
import { type ReactElement, type ReactNode } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View, type RefreshControlProps } from 'react-native';

import { creatorFactLine, experienceLabel, languageLabel, type MarketCreator } from '../../../../lib/marketplace';
import { fmt } from '../../../../lib/v2-format';
import { color, radius, shadow } from '../../../../theme/v2';
import { Icon, InstagramMark, Press, Skeleton, TikTokMark } from '../../../v2';
import { NicheTags } from '../../../marketplace/parts';

function open(url: string) {
  void Linking.openURL(url).catch(() => undefined);
}

function Social({ mark, name, handle, followers, url }: { mark: ReactNode; name: string; handle: string; followers: number | null; url: string }) {
  return (
    <Press accessibilityRole="link" accessibilityLabel={handle} onPress={() => open(url)} style={styles.social}>
      {mark}
      <Text numberOfLines={1} style={styles.socialCount}>
        {followers ? fmt(followers) : `@${handle}`}
      </Text>
      <Text numberOfLines={1} style={styles.socialHandle}>
        {followers ? `@${handle}` : name}
      </Text>
    </Press>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      {children}
    </View>
  );
}

function shortUrl(url: string): string {
  return url
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/\?.*$/, '')
    .slice(0, 40);
}

export function CreatorAbout({
  resume,
  bottomInset,
  refreshControl,
}: {
  /** undefined while it loads, null when the creator has no resume. */
  resume: MarketCreator | null | undefined;
  bottomInset: number;
  refreshControl?: ReactElement<RefreshControlProps>;
}) {
  const c = resume;
  const facts = c ? [creatorFactLine(c), c.languages.length ? c.languages.map(languageLabel).join(', ') : null].filter(Boolean) : [];
  const experience = c
    ? ([experienceLabel(c.experience), c.campaigns_done ? `${c.campaigns_done} campaigns` : null, c.companies_count > 0 ? `${c.companies_count} ${c.companies_count === 1 ? 'company' : 'companies'} on Noni` : null].filter(
        Boolean,
      ) as string[])
    : [];
  const blank = c && !c.tiktok && !c.instagram && !c.youtube && !c.bio && facts.length === 0 && experience.length === 0 && !c.best_campaign && c.niches.length === 0 && c.portfolio.length === 0;

  return (
    <ScrollView
      refreshControl={refreshControl}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingBottom: bottomInset,
        gap: 10,
      }}
    >
      {c === undefined ? (
        <>
          <Skeleton h={92} />
          <Skeleton h={120} />
        </>
      ) : c === null || blank ? (
        <Text style={styles.empty}>No profile yet</Text>
      ) : (
        <>
          {c.tiktok || c.instagram || c.youtube ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {c.tiktok ? <Social name="TikTok" mark={<TikTokMark size={22} brand />} handle={c.tiktok} followers={c.tiktok_followers} url={`https://www.tiktok.com/@${c.tiktok}`} /> : null}
              {c.instagram ? <Social name="Instagram" mark={<InstagramMark size={22} color={color.pink} />} handle={c.instagram} followers={c.instagram_followers} url={`https://www.instagram.com/${c.instagram}`} /> : null}
              {c.youtube ? <Social name="YouTube" mark={<Icon name="play_circle" size={22} color="#FF0000" />} handle={c.youtube} followers={c.youtube_followers} url={`https://www.youtube.com/@${c.youtube}`} /> : null}
            </View>
          ) : null}

          {c.bio || facts.length > 0 ? (
            <Block title="About">
              {c.bio ? <Text style={styles.body}>{c.bio}</Text> : null}
              {facts.length > 0 ? <Text style={[styles.meta, c.bio ? { marginTop: 8 } : null]}>{facts.join(' · ')}</Text> : null}
            </Block>
          ) : null}

          {experience.length > 0 || c.best_campaign ? (
            <Block title="Experience">
              {experience.length > 0 ? <Text style={styles.body}>{experience.join(' · ')}</Text> : null}
              {c.best_campaign ? <Text style={[styles.meta, experience.length > 0 ? { marginTop: 8 } : null]}>{c.best_campaign}</Text> : null}
            </Block>
          ) : null}

          {c.niches.length > 0 ? (
            <Block title="Interests">
              <NicheTags niches={c.niches} max={12} />
            </Block>
          ) : null}

          {c.portfolio.length > 0 ? (
            <Block title="Best videos">
              <View style={{ gap: 6 }}>
                {c.portfolio.slice(0, 8).map((p, i) => (
                  <Press key={`${p.url}-${i}`} accessibilityRole="link" onPress={() => open(p.url)} style={styles.link}>
                    <Icon name="play_circle" size={20} color={color.grey4} />
                    <Text numberOfLines={1} style={[styles.body, { flex: 1 }]}>
                      {p.note || shortUrl(p.url)}
                    </Text>
                    <Icon name="open_in_new" size={18} color={color.grey3} />
                  </Press>
                ))}
              </View>
            </Block>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    backgroundColor: color.card,
    borderRadius: radius.card,
    ...shadow.card,
  },
  title: {
    marginBottom: 6,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '700',
    color: color.grey4,
  },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '500', color: color.ink },
  meta: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: color.grey4 },
  social: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
    backgroundColor: color.card,
    borderRadius: radius.card,
    ...shadow.card,
  },
  socialCount: {
    marginTop: 8,
    maxWidth: '100%',
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: color.ink,
    fontVariant: ['tabular-nums'],
  },
  socialHandle: {
    maxWidth: '100%',
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: color.grey4,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: color.grey1,
  },
  empty: {
    paddingVertical: 40,
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: color.grey4,
  },
});
