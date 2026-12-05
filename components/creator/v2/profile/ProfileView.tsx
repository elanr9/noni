// The creator's own profile, opened from their photo on Home. It is their
// application: a company reads it to decide. Photo, name, bio and interests,
// their social accounts, their figures and campaigns once something is live,
// and their videos. It is one page and never scrolls: the videos take whatever
// height is left. Edit profile turns the top into one list, a row for each
// part, and a tap opens a sheet for that one thing.
// Takes its data as props so the dev preview renders it with no session.
import { useMemo, useState, type ReactElement } from 'react';
import { ActivityIndicator, Linking, RefreshControl, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type RefreshControlProps } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ageFromBirthYear, countryLabel, languageLabel, nicheLabel, socialAccounts, totalFollowers, type CreatorResume } from '../../../../lib/marketplace';
import { openVideo } from '../../../../lib/open-video';
import { fmt, today } from '../../../../lib/v2-format';
import type { V2Post } from '../../../../lib/v2-posts';
import { color, radius, shadow, space } from '../../../../theme/v2';
import { PostGrid } from '../../../admin/v2/creator/PostGrid';
import { LoadError } from '../../../admin/v2/posts/LoadError';
import type { ResumePatch } from '../../../marketplace/ResumeEditor';
import { CompanyMark } from '../../../shared/CompanyMark';
import { SocialMark } from '../../../shared/SocialMark';
import { Avatar, Icon, Press, Screen, Skeleton, tap } from '../../../v2';
import { toast } from '../../../v2/Toast';
import { NameSheet } from '../settings/AccountSheets';
import { ProfileEditSheet, profileVideos, type EditTarget } from './ProfileEditSheet';
import { VideoTile } from './VideoTile';

/** `posts` opens on the grid of everything they made. */
export type ProfilePage = 'profile' | 'posts';
export type PhotoState = 'idle' | 'uploading' | 'done';
export type ProfileCompany = { id: string; name: string; logoPath: string | null };
/** A campaign they are in or were in. `views` is null when their posts there are not loaded. */
export type ProfileExperience = ProfileCompany & { posts: number; views: number | null; /** In it now; false once they have left. */ active: boolean; /** onCampaign has somewhere to take them. */ opens?: boolean };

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
  /** Every company they create for: more than one tags each post with its company. */
  companies: ProfileCompany[];
  /** Every campaign they are in or were in, the ones they are in now first. Nothing here is typed in by the creator. */
  experience?: ProfileExperience[];
  /** Opens a campaign from the profile. Without it, a campaign with posts opens those posts. */
  onCampaign?: (c: ProfileExperience) => void;
  onPost: (p: V2Post) => void;
  /** Saves the parts of the profile given. */
  save: (patch: ResumePatch) => Promise<void>;
  /** Dev preview: opens editable. */
  startEditing?: boolean;
  /** Dev preview: the edit sheet it opens with. */
  startTarget?: EditTarget | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Dev preview: the page it opens on. */
  startPage?: ProfilePage;
}

function open(url: string) {
  tap();
  void Linking.openURL(url).catch(() => undefined);
}

const AVATAR = 96;

/** The photo on its white edge with the camera disc: a spinner while it uploads, a green tick once it lands. */
function Photo({ name, photo, state, onPress }: { name: string | null; photo: string | null; state: PhotoState; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel="Change photo" accessibilityState={{ busy: state === 'uploading' }} onPress={onPress} disabled={state === 'uploading'} style={styles.photo}>
      <Avatar name={name ?? undefined} photo={photo} size={AVATAR} ring={false} />
      {state === 'uploading' ? (
        <Animated.View entering={FadeIn.duration(160)} style={styles.photoBusy}>
          <ActivityIndicator color={color.blueDeep} />
        </Animated.View>
      ) : null}
      <View style={[styles.disc, { backgroundColor: state === 'done' ? color.green : color.blue }]}>
        {state === 'done' ? (
          <Animated.View key="done" entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
            <Icon name="check" size={16} color={color.white} />
          </Animated.View>
        ) : (
          <Icon name="photo_camera" size={15} color={color.white} />
        )}
      </View>
    </Press>
  );
}

/** One figure of the strip; with onPress it opens what it counts. */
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

/** One part of the profile in the edit list: what it is, what it says now, and the way in. */
function EditRow({ label, value, lines = 1, last = false, onPress }: { label: string; value: string | null; lines?: number; last?: boolean; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityLabel={`Edit ${label}`} onPress={onPress} style={[styles.editRow, last ? { borderBottomWidth: 0 } : null]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.editLabelSmall}>{label}</Text>
        <Text numberOfLines={lines} style={[styles.editValue, value ? null : { color: color.grey3 }]}>
          {value || 'Add'}
        </Text>
      </View>
      <Icon name="chevron_right" size={22} color={color.grey3} />
    </Press>
  );
}

/** Three phone shaped frames fanned like prints, the middle one in front: the empty state's picture of what goes here. */
const FAN = [
  { x: 0, y: 16, w: 84, h: 138, turn: '-8deg', bg: color.blueTint, front: false },
  { x: 112, y: 16, w: 84, h: 138, turn: '8deg', bg: color.blueTint, front: false },
  { x: 50, y: 0, w: 96, h: 160, turn: '0deg', bg: color.blue, front: true },
];

const count = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;

export function ProfileView({ name, photo, photoState = 'idle', onPhoto, saveName, onSettings, resume, posts, failed = false, onRetry, companies, experience = [], onCampaign, onPost, save, startEditing = false, startTarget = null, refreshing = false, onRefresh, startPage = 'profile' }: ProfileViewProps) {
  const insets = useSafeAreaInsets();
  // null is the profile; 'all' every post; a company id that company's posts.
  const [grid, setGrid] = useState<string | null>(startPage === 'posts' ? 'all' : null);
  const [naming, setNaming] = useState(false);
  const [editing, setEditing] = useState(startEditing);
  const [target, setTarget] = useState<EditTarget | null>(startTarget);
  const bottom = insets.bottom + 16;
  // The videos are as tall as the room the page has left for them.
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const onRoom = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setRoom((cur) => (cur && Math.abs(cur.w - w) < 1 && Math.abs(cur.h - h) < 1 ? cur : { w, h }));
  };
  const refresh: ReactElement<RefreshControlProps> | undefined = onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.grey4} colors={[color.blue]} /> : undefined;

  // Everything they made, newest first, never a day still to come.
  const mine = useMemo(() => {
    const now = today();
    return (posts ?? []).filter((p) => p.state !== 'Open' && p.date <= now).sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [posts]);
  const live = mine.filter((p) => p.state === 'Posted');
  const views = live.reduce((n, p) => n + p.views, 0);
  const byId = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const hasPostsIn = useMemo(() => new Set(mine.map((p) => p.companyId).filter(Boolean)), [mine]);

  const r = resume;
  const accounts = socialAccounts(r);
  const followers = totalFollowers(accounts);
  const age = ageFromBirthYear(r?.birth_year);
  const place = [r?.location, r?.country && r.country !== 'US' ? countryLabel(r.country) : null].filter(Boolean).join(', ');
  const facts = [place, age !== null ? String(age) : null, (r?.languages ?? []).slice(0, 3).map(languageLabel).join(', ')].filter(Boolean).join(' · ');
  const bio = r?.bio?.trim() || null;
  const niches = r?.niches ?? [];
  const saved = profileVideos(r);
  const videos = saved.map((v) => v.url);
  const languages = (r?.languages ?? []).map(languageLabel).join(', ');

  const change = async (patch: ResumePatch) => {
    try {
      await save(patch);
      tap();
    } catch {
      toast.error('Could not save. Try again.');
    }
  };
  // Someone who told Noni they are brand new has no videos to show: their profile never asks for any. They can still add one from Edit profile.
  const asksVideos = r?.experience !== 'new';
  const loading = r === undefined || (posts === null && !failed);
  // A creator with nothing live yet gets no row of zeros.
  const active = mine.length > 0;

  if (grid !== null) {
    const shown = grid === 'all' ? mine : mine.filter((p) => p.companyId === grid);
    const tagFor =
      grid === 'all' && companies.length > 1
        ? (p: V2Post) => {
            const c = p.companyId ? byId.get(p.companyId) : undefined;
            return c ? <CompanyMark companyId={c.id} name={c.name} logoPath={c.logoPath} size={22} radius={7} style={styles.tag} /> : null;
          }
        : undefined;
    return (
      <Screen back={() => setGrid(null)} title={grid === 'all' ? 'Posts' : (experience.find((e) => e.id === grid)?.name ?? byId.get(grid)?.name ?? 'Posts')}>
        <Animated.View entering={FadeIn.duration(160)} style={{ flex: 1 }}>
          <PostGrid posts={shown} onPost={onPost} empty="No posts yet" bottomInset={bottom} refreshControl={refresh} tagFor={tagFor} />
        </Animated.View>
      </Screen>
    );
  }

  return (
    <>
      <Screen
        back={editing ? () => setEditing(false) : true}
        right={
          editing ? (
            <Press accessibilityRole="button" accessibilityLabel="Done" onPress={() => setEditing(false)} style={[styles.edit, styles.done]}>
              <Text style={[styles.editLabel, { color: color.white }]}>Done</Text>
            </Press>
          ) : (
            <>
              <Press accessibilityRole="button" accessibilityLabel="Edit profile" disabled={r === undefined} onPress={() => setEditing(true)} style={styles.edit}>
                <Icon name="edit" size={16} color={color.ink} />
                <Text style={styles.editLabel}>Edit profile</Text>
              </Press>
              <Press accessibilityRole="button" accessibilityLabel="Settings" onPress={onSettings} style={styles.gear}>
                <Icon name="settings" size={20} color={color.ink} />
              </Press>
            </>
          )
        }
      >
        {/* One page. It only scrolls on a phone too short to hold it. */}
        <ScrollView bounces={false} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingTop: 4, paddingBottom: bottom }}>
          <View style={{ alignItems: 'center' }}>
            <Photo name={name} photo={photo} state={photoState} onPress={onPhoto} />
            {editing ? null : (
              <>
                <Press accessibilityRole="button" accessibilityLabel="Edit name" onPress={() => setNaming(true)} style={{ marginTop: 10, minHeight: 34, justifyContent: 'center' }}>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.name, name ? null : { color: color.grey4 }]}>
                    {name || 'Add your name'}
                  </Text>
                </Press>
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
              </>
            )}
          </View>

          {editing ? (
            <Animated.View entering={FadeIn.duration(180)} style={styles.editList}>
              <EditRow label="Name" value={name} onPress={() => setNaming(true)} />
              <EditRow label="Hometown" value={r?.location ?? null} onPress={() => setTarget('hometown')} />
              <EditRow label="Bio" value={bio} lines={2} onPress={() => setTarget('bio')} />
              <EditRow label="Languages" value={languages || null} onPress={() => setTarget('languages')} />
              <EditRow last label="Interests" value={niches.map(nicheLabel).join(', ') || null} onPress={() => setTarget('interests')} />
            </Animated.View>
          ) : null}

          {failed ? (
            <View style={{ marginTop: 20 }}>
              <LoadError onRetry={onRetry ?? (() => undefined)} />
            </View>
          ) : loading ? (
            <Skeleton h={120} style={{ marginTop: 20, marginBottom: 0 }} />
          ) : (
            <Animated.View entering={FadeIn.duration(200)} style={{ flex: 1 }}>
              {accounts.length > 0 || editing ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rail} contentContainerStyle={styles.railIn}>
                  {accounts.map((a) => (
                    <Press key={a.key} accessibilityRole={editing ? 'button' : 'link'} accessibilityLabel={`${editing ? 'Edit ' : ''}${a.name}, ${a.handle}`} onPress={() => (editing ? setTarget(a.key) : open(a.url))} style={styles.account}>
                      <SocialMark k={a.key} size={32} />
                      <View style={{ flexShrink: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={styles.accountHandle}>
                          {a.key === 'linkedin' ? a.handle : `@${a.handle}`}
                        </Text>
                        {a.followers ? <Text numberOfLines={1} style={styles.accountSub}>{`${fmt(a.followers)} followers`}</Text> : null}
                      </View>
                    </Press>
                  ))}
                  {editing && accounts.length < 5 ? (
                    <Press accessibilityRole="button" accessibilityLabel="Add account" onPress={() => setTarget('account')} style={styles.account}>
                      <View style={styles.plus}>
                        <Icon name="add" size={20} color={color.blue} weight={700} />
                      </View>
                      <Text style={styles.accountHandle}>Add account</Text>
                    </Press>
                  ) : null}
                </ScrollView>
              ) : null}

              {active && !editing ? (
                <View style={styles.figures}>
                  {followers !== null ? <Figure v={fmt(followers)} label="Followers" /> : null}
                  <Figure v={fmt(views)} label="Views" />
                  <Figure v={fmt(mine.length)} label={mine.length === 1 ? 'Post' : 'Posts'} onPress={mine.length > 0 ? () => setGrid('all') : undefined} />
                </View>
              ) : null}

              {/* The videos fill what is left of the page, up to a phone's own shape. With none yet it is one card, not three empty frames. */}
              {videos.length === 0 ? (
                asksVideos || editing ? (
                  <Press accessibilityRole="button" accessibilityLabel="Add your best videos" onPress={() => setTarget('video')} style={styles.invite}>
                    <View style={styles.fan}>
                      {FAN.map((f, i) => (
                        <View key={i} style={[styles.frame, { left: f.x, top: f.y, width: f.w, height: f.h, backgroundColor: f.bg, transform: [{ rotate: f.turn }] }]}>
                          {f.front ? (
                            <View style={styles.play}>
                              <Icon name="play_arrow" size={26} color={color.blue} />
                            </View>
                          ) : null}
                        </View>
                      ))}
                    </View>
                    <View style={styles.inviteButton}>
                      <Icon name="add" size={20} color={color.white} weight={700} />
                      <Text style={styles.inviteLabel}>Add your best videos</Text>
                    </View>
                  </Press>
                ) : null
              ) : (
                <View onLayout={onRoom} style={styles.videos}>
                  {room
                    ? (() => {
                        const w = (room.w - 16) / 3;
                        const h = Math.min(room.h, (w * 16) / 9);
                        return (
                          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, height: h }}>
                            {videos.map((url) => (
                              <View key={url} style={{ width: w }}>
                                <VideoTile url={url} ratio={w / h} onPress={editing ? undefined : () => (tap(), void openVideo(url))} onRemove={editing ? () => void change({ portfolio: saved.filter((v) => v.url !== url) }) : undefined} />
                              </View>
                            ))}
                            {videos.length < 3 ? (
                              <Press accessibilityRole="button" accessibilityLabel="Add video" onPress={() => setTarget('video')} style={[styles.slot, { width: w }]}>
                                <View style={styles.plusOn}>
                                  <Icon name="add" size={22} color={color.white} weight={700} />
                                </View>
                                <Text style={styles.slotLabel}>Add video</Text>
                              </Press>
                            ) : null}
                          </View>
                        );
                      })()
                    : null}
                </View>
              )}

              {/* Their campaigns, now and before, along the bottom: one row that runs left to right however many there are. */}
              {experience.length > 0 && !editing ? (
                <View style={styles.campaigns}>
                  <Text style={styles.section}>Campaigns</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.campaignRail} contentContainerStyle={styles.campaignRailIn}>
                    {experience.map((e) => {
                      const sub = [e.active ? 'Active' : 'Past', e.posts > 0 ? count(e.posts, 'post', 'posts') : null].filter(Boolean).join(' · ');
                      const go = onCampaign && e.opens ? () => onCampaign(e) : hasPostsIn.has(e.id) ? () => setGrid(e.id) : undefined;
                      const body = (
                        <>
                          <CompanyMark companyId={e.id} name={e.name} logoPath={e.logoPath} size={40} radius={12} />
                          <View style={{ flexShrink: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={styles.accountHandle}>
                              {e.name}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                              <View style={[styles.dot, { backgroundColor: e.active ? color.green : color.grey3 }]} />
                              <Text numberOfLines={1} style={styles.accountSub}>
                                {sub}
                              </Text>
                            </View>
                          </View>
                          {go ? <Icon name="chevron_right" size={20} color={color.grey3} /> : null}
                        </>
                      );
                      return go ? (
                        <Press key={e.id} accessibilityRole="button" accessibilityLabel={`${e.name}, ${sub}`} onPress={go} style={styles.campaign}>
                          {body}
                        </Press>
                      ) : (
                        <View key={e.id} accessibilityLabel={`${e.name}, ${sub}`} style={styles.campaign}>
                          {body}
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </Animated.View>
          )}
        </ScrollView>
      </Screen>

      <NameSheet open={naming} onClose={() => setNaming(false)} current={name ?? ''} save={saveName} />
      <ProfileEditSheet target={target} onTarget={setTarget} resume={r ?? null} save={save} />
    </>
  );
}

const styles = StyleSheet.create({
  edit: { height: 36, paddingLeft: 12, paddingRight: 14, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: color.card, ...shadow.card },
  editLabel: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: color.ink },
  done: { paddingLeft: 16, paddingRight: 16, backgroundColor: color.blue },
  editList: { marginTop: 16, paddingHorizontal: 16, backgroundColor: color.card, borderRadius: 20, ...shadow.card },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 58, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: color.grey1 },
  editLabelSmall: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: color.grey4 },
  editValue: { marginTop: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', color: color.ink },
  gear: { width: 36, height: 36, marginLeft: 4, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  photo: { padding: 4, borderRadius: radius.pill, backgroundColor: color.card, ...shadow.card },
  photoBusy: { position: 'absolute', top: 4, left: 4, width: AVATAR, height: AVATAR, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.6)', alignItems: 'center', justifyContent: 'center' },
  disc: { position: 'absolute', right: 2, bottom: 2, width: 30, height: 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: color.card },
  name: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' },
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
  rail: { flexGrow: 0, marginHorizontal: -space.screen, marginTop: 4, marginBottom: -20 },
  railIn: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: space.screen, gap: 8, paddingTop: 8, paddingBottom: 20 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, maxWidth: 230, paddingLeft: 10, paddingRight: 16, backgroundColor: color.card, borderRadius: 18, ...shadow.card },
  accountHandle: { fontSize: 15, lineHeight: 19, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  accountSub: { fontSize: 12, lineHeight: 15, fontWeight: '500', color: color.grey4 },
  plus: { width: 32, height: 32, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' },
  videos: { flex: 1, minHeight: 96, marginTop: 16, justifyContent: 'flex-start' },
  slot: { borderRadius: radius.card, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center', gap: 10 },
  slotLabel: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: color.blueDeep },
  plusOn: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' },
  invite: { flex: 1, minHeight: 250, marginTop: 8, alignItems: 'center', justifyContent: 'center', gap: 22 },
  inviteButton: { height: 48, paddingLeft: 16, paddingRight: 22, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill, backgroundColor: color.blue },
  inviteLabel: { fontSize: 16, lineHeight: 20, fontWeight: '700', letterSpacing: -0.2, color: color.white },
  fan: { width: 196, height: 160 },
  frame: { position: 'absolute', borderRadius: 18, borderWidth: 4, borderColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  play: { width: 44, height: 44, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' },
  campaigns: { marginTop: 16 },
  section: { fontSize: 13, lineHeight: 17, fontWeight: '700', color: color.grey4 },
  campaignRail: { flexGrow: 0, marginHorizontal: -space.screen, marginBottom: -20 },
  campaignRailIn: { paddingHorizontal: space.screen, gap: 8, paddingTop: 8, paddingBottom: 20 },
  campaign: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 64, minWidth: 190, maxWidth: 260, paddingLeft: 12, paddingRight: 10, backgroundColor: color.card, borderRadius: 20, ...shadow.card },
  dot: { width: 7, height: 7, borderRadius: radius.pill },
  tag: { borderWidth: 1.5, borderColor: color.white },
});
