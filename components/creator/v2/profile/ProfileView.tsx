// The creator's own profile, opened from their photo on Home: photo, name and
// where they are, three figures across every company, then their posts and
// the profile brands read. Takes its data as props so the dev preview renders
// it with no session.
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, Linking, RefreshControl, ScrollView, StyleSheet, Text, View, type RefreshControlProps } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withSequence, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ageFromBirthYear, countryLabel, genderLabel, languageLabel, missingToApply, type CreatorResume } from '../../../../lib/marketplace';
import { fmt, money, today } from '../../../../lib/v2-format';
import type { V2Post } from '../../../../lib/v2-posts';
import { isVideoLink } from '../../../../lib/video-thumb';
import { color, radius, shadow, space } from '../../../../theme/v2';
import { PostGrid } from '../../../admin/v2/creator/PostGrid';
import { LoadError } from '../../../admin/v2/posts/LoadError';
import { SettingsCard, SettingsRow } from '../../../admin/v2/settings/SettingsParts';
import { NicheTags } from '../../../marketplace/parts';
import type { Tab as EditorTab } from '../../../marketplace/ResumeEditor';
import { CompanyMark } from '../../../shared/CompanyMark';
import { Avatar, Button, Icon, InstagramMark, Press, Screen, Skeleton, SwipeTabs, TikTokMark, UnderlineTabs, tap } from '../../../v2';
import { NameSheet } from '../settings/AccountSheets';
import { VideoTile, YOUTUBE_RED } from './VideoTile';

export type ProfilePage = 'posts' | 'about';
export type PhotoState = 'idle' | 'uploading' | 'done';
export type ProfileCompany = { id: string; name: string; logoPath: string | null };

const PAGES: { key: ProfilePage; label: string }[] = [
  { key: 'posts', label: 'Posts' },
  { key: 'about', label: 'About' },
];

export interface ProfileViewProps {
  name: string | null;
  photo: string | null;
  photoState?: PhotoState;
  onPhoto: () => void;
  saveName: (name: string) => Promise<void>;
  onSettings: () => void;
  /** undefined while it loads, null when nothing is filled in yet. */
  resume: CreatorResume | null | undefined;
  /** Everything they made in every company; null while it loads. */
  posts: V2Post[] | null;
  /** The posts could not be loaded. */
  failed?: boolean;
  onRetry?: () => void;
  /** Paid into their wallets, every company, cents. */
  earnedCents: number;
  /** Every company they create for: more than one tags each post with its company. */
  companies: ProfileCompany[];
  onPost: (p: V2Post) => void;
  /** Opens the editor, on a tab when one is given. */
  onEdit: (tab?: EditorTab) => void;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Dev preview: the tab it opens on. */
  startPage?: ProfilePage;
}

function Figure({ v, label }: { v: string | number; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={styles.figure}>{v}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

/** The photo with its camera disc: a spinner while it uploads, a green tick that pops when it lands. */
function Photo({ name, photo, state, onPress }: { name: string | null; photo: string | null; state: PhotoState; onPress: () => void }) {
  const pop = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));
  useEffect(() => {
    if (state === 'done') pop.set(withSequence(withSpring(1.08, { damping: 8, stiffness: 420 }), withSpring(1, { damping: 14 })));
  }, [state, pop]);
  return (
    <Press accessibilityRole="button" accessibilityLabel="Change photo" accessibilityState={{ busy: state === 'uploading' }} onPress={onPress} disabled={state === 'uploading'}>
      <Animated.View style={style}>
        <Avatar name={name ?? undefined} photo={photo} size={72} ring={false} />
        {state === 'uploading' ? (
          <Animated.View entering={FadeIn.duration(160)} style={[StyleSheet.absoluteFill, { borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' }]}>
            <ActivityIndicator color={color.blueDeep} />
          </Animated.View>
        ) : null}
      </Animated.View>
      <View style={[styles.disc, { backgroundColor: state === 'done' ? color.green : color.blue }]}>
        {state === 'done' ? (
          <Animated.View key="done" entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
            <Icon name="check" size={15} color={color.white} />
          </Animated.View>
        ) : (
          <Icon name="photo_camera" size={14} color={color.white} />
        )}
      </View>
    </Press>
  );
}

function Handle({ mark, handle }: { mark: ReactNode; handle: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, minWidth: 0 }}>
      {mark}
      <Text numberOfLines={1} style={styles.handle}>{`@${handle}`}</Text>
    </View>
  );
}

export function ProfileView({ name, photo, photoState = 'idle', onPhoto, saveName, onSettings, resume, posts, failed = false, onRetry, earnedCents, companies, onPost, onEdit, refreshing = false, onRefresh, startPage = 'posts' }: ProfileViewProps) {
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<ProfilePage>(startPage);
  const [naming, setNaming] = useState(false);
  const bottom = insets.bottom + 16;
  const refresh: ReactElement<RefreshControlProps> | undefined = onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} colors={[color.blue]} /> : undefined;

  // Everything they made, newest first, never a day still to come.
  const mine = useMemo(() => {
    const now = today();
    return (posts ?? []).filter((p) => p.state !== 'Open' && p.date <= now).sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [posts]);
  const live = mine.filter((p) => p.state === 'Posted');
  const views = live.reduce((n, p) => n + p.views, 0);
  const place = [resume?.location, countryLabel(resume?.country)].filter(Boolean).join(', ');
  const byId = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const tagFor =
    companies.length > 1
      ? (p: V2Post) => {
          const c = p.companyId ? byId.get(p.companyId) : undefined;
          return c ? <CompanyMark companyId={c.id} name={c.name} logoPath={c.logoPath} size={22} radius={7} style={styles.tag} /> : null;
        }
      : undefined;

  return (
    <>
      <Screen
        back
        right={
          <Press accessibilityRole="button" accessibilityLabel="Settings" onPress={onSettings} style={styles.gear}>
            <Icon name="settings" size={20} color={color.ink} />
          </Press>
        }
      >
        <View style={{ paddingHorizontal: space.screen, paddingTop: 2 }}>
          <View style={styles.who}>
            <Photo name={name} photo={photo} state={photoState} onPress={onPhoto} />
            {posts === null && !failed ? (
              <Skeleton h={44} style={{ flex: 1, marginBottom: 0 }} />
            ) : (
              <Animated.View entering={FadeIn.duration(220)} style={{ flex: 1, flexDirection: 'row' }}>
                <Figure v={live.length} label="posts" />
                <Figure v={fmt(views)} label="views" />
                <Figure v={money(earnedCents)} label="earned" />
              </Animated.View>
            )}
          </View>
          <Press accessibilityRole="button" accessibilityLabel="Edit name" onPress={() => setNaming(true)} style={styles.nameRow}>
            <Text numberOfLines={1} style={[styles.name, name ? null : { color: color.grey4 }]}>
              {name || 'Add your name'}
            </Text>
            <Icon name="edit" size={16} color={color.grey3} />
          </Press>
          {place || resume?.tiktok || resume?.instagram || resume?.youtube ? (
            <View style={styles.facts}>
              {place ? (
                <Text numberOfLines={1} style={[styles.handle, { flexShrink: 0, maxWidth: '50%' }]}>
                  {place}
                </Text>
              ) : null}
              {resume?.tiktok ? <Handle mark={<TikTokMark size={14} brand />} handle={resume.tiktok} /> : null}
              {resume?.instagram ? <Handle mark={<InstagramMark size={14} color={color.pink} />} handle={resume.instagram} /> : null}
              {resume?.youtube && !(resume.tiktok && resume.instagram) ? <Handle mark={<Icon name="play_circle" size={15} color={YOUTUBE_RED} />} handle={resume.youtube} /> : null}
            </View>
          ) : null}
          <UnderlineTabs items={PAGES} value={page} onChange={setPage} style={{ marginTop: 12, marginBottom: 12 }} />
        </View>
        <SwipeTabs keys={PAGES.map((p) => p.key)} value={page} onChange={setPage} style={{ flex: 1 }}>
        {page === 'about' ? (
          <About resume={resume} onEdit={onEdit} bottomInset={bottom} refreshControl={refresh} />
        ) : failed ? (
          <View style={{ paddingHorizontal: space.screen }}>
            <LoadError onRetry={onRetry ?? (() => undefined)} />
          </View>
        ) : posts === null ? (
          <View style={{ flexDirection: 'row', gap: 2 }}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} h={170} r={0} style={{ flex: 1, marginBottom: 0, boxShadow: 'none', backgroundColor: color.grey2 }} />
            ))}
          </View>
        ) : (
          <PostGrid posts={mine} onPost={onPost} empty="No posts yet" bottomInset={bottom} refreshControl={refresh} tagFor={tagFor} />
        )}
        </SwipeTabs>
      </Screen>
      <NameSheet open={naming} onClose={() => setNaming(false)} current={name ?? ''} save={saveName} />
    </>
  );
}

function open(url: string) {
  tap();
  void Linking.openURL(url).catch(() => undefined);
}

function Social({ mark, name, handle, followers, url }: { mark: ReactNode; name: string; handle: string; followers: number | null; url: string }) {
  return (
    <Press accessibilityRole="link" accessibilityLabel={`@${handle}`} onPress={() => open(url)} style={styles.social}>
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
    <View>
      <Text style={styles.title}>{title}</Text>
      {children}
    </View>
  );
}

/** The tab of the editor that fills in something `missingToApply` names. */
function tabFor(missing: string): EditorTab {
  return missing.includes('age') ? 'you' : 'socials';
}

function About({ resume, onEdit, bottomInset, refreshControl }: { resume: CreatorResume | null | undefined; onEdit: (tab?: EditorTab) => void; bottomInset: number; refreshControl?: ReactElement<RefreshControlProps> }) {
  const r = resume;
  const missing = r === undefined ? [] : missingToApply(r);
  const age = ageFromBirthYear(r?.birth_year);
  const you = [age !== null ? String(age) : null, genderLabel(r?.gender)].filter(Boolean).join(' · ');
  const videos = (r?.portfolio ?? []).map((v) => v.url).filter(isVideoLink).slice(0, 3);
  const hasSocial = !!(r?.tiktok || r?.instagram || r?.youtube);
  const hasFacts = !!you || !!r?.languages.length || !!r?.niches.length;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView refreshControl={refreshControl} alwaysBounceVertical={!!refreshControl} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 12, gap: 10 }}>
        {r === undefined ? (
          <>
            <Skeleton h={92} style={{ marginBottom: 0 }} />
            <Skeleton h={120} style={{ marginBottom: 0 }} />
          </>
        ) : (
          <Animated.View entering={FadeIn.duration(220)} style={{ gap: 10 }}>
            {missing.length > 0 ? (
              <View style={{ marginBottom: -8 }}>
                <SettingsCard>
                  {missing.map((m, i) => (
                    <SettingsRow key={m} icon="add" label={`Add ${m}`} last={i === missing.length - 1} onPress={() => onEdit(tabFor(m))} />
                  ))}
                </SettingsCard>
              </View>
            ) : null}

            {hasSocial && r ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {r.tiktok ? <Social name="TikTok" mark={<TikTokMark size={22} brand />} handle={r.tiktok} followers={r.tiktok_followers} url={`https://www.tiktok.com/@${r.tiktok}`} /> : null}
                {r.instagram ? <Social name="Instagram" mark={<InstagramMark size={22} color={color.pink} />} handle={r.instagram} followers={r.instagram_followers} url={`https://www.instagram.com/${r.instagram}`} /> : null}
                {r.youtube ? <Social name="YouTube" mark={<Icon name="play_circle" size={22} color={YOUTUBE_RED} />} handle={r.youtube} followers={r.youtube_followers} url={`https://www.youtube.com/@${r.youtube}`} /> : null}
              </View>
            ) : null}

            {hasFacts && r ? (
              <View style={styles.card}>
                {you ? (
                  <Block title="You">
                    <Text style={styles.body}>{you}</Text>
                  </Block>
                ) : null}
                {r.languages.length > 0 ? (
                  <Block title="Languages">
                    <Text style={styles.body}>{r.languages.map(languageLabel).join(', ')}</Text>
                  </Block>
                ) : null}
                {r.niches.length > 0 ? (
                  <Block title="Interests">
                    <NicheTags niches={r.niches} max={5} />
                  </Block>
                ) : null}
              </View>
            ) : null}

            {videos.length > 0 ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {videos.map((url) => (
                  <VideoTile key={url} url={url} ratio={4 / 5} onPress={() => open(url)} />
                ))}
                {Array.from({ length: 3 - videos.length }, (_, i) => (
                  <View key={i} style={{ flex: 1 }} />
                ))}
              </View>
            ) : null}
          </Animated.View>
        )}
      </ScrollView>
      <View style={{ flexDirection: 'row', paddingHorizontal: space.screen, paddingTop: 8, paddingBottom: bottomInset }}>
        <Button label="Edit profile" icon="edit" onPress={() => onEdit()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  gear: { width: 36, height: 36, borderRadius: 999, backgroundColor: color.grey2, alignItems: 'center', justifyContent: 'center' },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 2 },
  disc: { position: 'absolute', right: -3, bottom: -3, width: 26, height: 26, borderRadius: 999, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: color.bg },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', maxWidth: '100%', minHeight: 44, paddingHorizontal: 2, marginTop: 4 },
  name: { flexShrink: 1, fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.3, color: color.ink },
  facts: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 2, marginTop: -4, minHeight: 20 },
  handle: { flexShrink: 1, fontSize: 14, lineHeight: 18, fontWeight: '500', color: color.grey4 },
  figure: { fontSize: 19, lineHeight: 24, fontWeight: '800', letterSpacing: -0.3, color: color.ink, fontVariant: ['tabular-nums'] },
  figureLabel: { fontSize: 13, lineHeight: 16, fontWeight: '500', color: color.grey4 },
  tag: { borderWidth: 1.5, borderColor: color.white },
  card: { padding: 16, gap: 14, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  title: { marginBottom: 5, fontSize: 13, lineHeight: 16, fontWeight: '700', color: color.grey4 },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '500', color: color.ink },
  social: { flex: 1, minWidth: 0, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  socialCount: { marginTop: 8, maxWidth: '100%', fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.3, color: color.ink, fontVariant: ['tabular-nums'] },
  socialHandle: { maxWidth: '100%', fontSize: 12, lineHeight: 16, fontWeight: '500', color: color.grey4 },
});
