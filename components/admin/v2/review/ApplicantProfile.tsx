// A creator's application, full screen: their profile as they built it (photo,
// name, bio, interests, figures, every social account, the campaigns they
// posted for, their videos), why they applied, and one decision at the bottom.
// Takes its data as props so the dev preview renders it with no session.
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { countryLabel, languageLabel, nicheLabel, socialAccounts, totalFollowers, type MarketCreator } from '../../../../lib/marketplace';
import type { CreatorExtras } from '../../../../lib/marketplace-api';
import { fmt } from '../../../../lib/v2-format';
import { openVideo } from '../../../../lib/open-video';
import { isVideoLink } from '../../../../lib/video-thumb';
import { color, radius, shadow, space, tone, type Tone } from '../../../../theme/v2';
import { VideoTile } from '../../../creator/v2/profile/VideoTile';
import { NICHE_ICON } from '../../../marketplace/ResumeEditor';
import { CompanyMark } from '../../../shared/CompanyMark';
import { SocialMark } from '../../../shared/SocialMark';
import { Avatar, Button, Icon, Press, Screen, tap, type IconName } from '../../../v2';

export interface ApplicantProfileProps {
  creator: MarketCreator;
  photo: string | null;
  /** undefined while it loads, null when the server could not say. */
  extras: CreatorExtras | null | undefined;
  /** A decision is on its way. */
  busy?: boolean;
  onDecide: (accept: boolean) => void;
  onReport: () => void;
  onBack?: () => void;
}

const AVATAR = 104;
const TONES: Tone[] = ['blue', 'green', 'amber', 'purple', 'pink'];

function open(url: string) {
  tap();
  void Linking.openURL(url).catch(() => undefined);
}

const count = (n: number, one: string, many: string) => `${fmt(n)} ${n === 1 ? one : many}`;

export function ApplicantProfile({ creator: c, photo, extras, busy = false, onDecide, onReport, onBack }: ApplicantProfileProps) {
  const name = c.full_name?.trim() || 'Creator';
  const first = name.split(/\s+/)[0];
  const accounts = socialAccounts({ ...c, linkedin: extras?.linkedin, x: extras?.x });
  const followers = totalFollowers(accounts) ?? (c.followers && c.followers > 0 ? c.followers : null);
  const place = [c.location, c.country && c.country !== 'US' ? countryLabel(c.country) : null].filter(Boolean).join(', ');
  const facts = [place, c.age !== null ? String(c.age) : null, c.languages.slice(0, 3).map(languageLabel).join(', ')].filter(Boolean).join(' · ');
  const bio = c.bio?.trim() || null;
  const note = c.application_note?.trim() || null;
  const experience = extras?.experience ?? [];
  const campaigns = experience.length;
  const videos = c.portfolio.map((v) => v.url).filter(isVideoLink).slice(0, 3);
  // A creator with nothing live yet gets no row of zeros.
  const figures: { v: string | number; label: string }[] = [];
  if (followers !== null) figures.push({ v: fmt(followers), label: 'Followers' });
  if (c.posts_live > 0) figures.push({ v: fmt(c.total_views), label: 'Views' });
  if (campaigns > 0) figures.push({ v: campaigns, label: campaigns === 1 ? 'Campaign' : 'Campaigns' });

  return (
    <Screen
      back={onBack ?? true}
      right={
        <Press accessibilityRole="button" accessibilityLabel="Report or block" onPress={onReport} style={styles.round}>
          <Icon name="flag" size={19} color={color.grey4} />
        </Press>
      }
      footer={
        <>
          <Button label="Decline" variant="quiet" disabled={busy} onPress={() => onDecide(false)} />
          <Button label="Accept" icon="check" disabled={busy} onPress={() => onDecide(true)} />
        </>
      }
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.screen, paddingTop: 4, paddingBottom: 28 }}>
        <View style={{ alignItems: 'center' }}>
          <View style={styles.photo}>
            <Avatar name={name} photo={photo} size={AVATAR} ring={false} />
          </View>
          <Text numberOfLines={2} style={styles.name}>
            {name}
          </Text>
          {facts ? (
            <Text numberOfLines={2} style={styles.facts}>
              {facts}
            </Text>
          ) : null}
          {bio ? <Text style={styles.bio}>{bio}</Text> : null}
          {c.niches.length > 0 ? (
            <View style={styles.niches}>
              {c.niches.map((n, i) => {
                const t = tone[TONES[i % TONES.length]];
                const icon = (NICHE_ICON as Record<string, IconName | undefined>)[n];
                return (
                  <View key={n} style={[styles.niche, { backgroundColor: t.tint }]}>
                    {icon ? <Icon name={icon} size={16} color={t.fg} /> : null}
                    <Text style={[styles.nicheLabel, { color: t.text }]}>{nicheLabel(n)}</Text>
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>

        {note ? (
          <View accessibilityLabel={`Why ${first} applied: ${note}`} style={styles.why}>
            <Text style={styles.whyLabel}>Why {first} applied</Text>
            <Text style={styles.whyText}>{note}</Text>
          </View>
        ) : null}

        {figures.length > 0 ? (
          <View style={[styles.card, { flexDirection: 'row', paddingVertical: 18 }]}>
            {figures.map((f, i) => (
              <View key={f.label} style={[styles.figureCell, i === 0 ? null : styles.figureRule]}>
                <Text style={styles.figure}>{f.v}</Text>
                <Text style={styles.figureLabel}>{f.label}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {accounts.length > 0 ? (
          <ScrollView horizontal scrollEnabled={accounts.length > 2} showsHorizontalScrollIndicator={false} style={styles.rail} contentContainerStyle={styles.railIn}>
            {accounts.map((a) => (
              <Press key={a.key} accessibilityRole="link" accessibilityLabel={`${a.name}, ${a.handle}`} onPress={() => open(a.url)} style={[styles.account, accounts.length === 1 ? { maxWidth: '100%' } : null]}>
                <View style={styles.accountTop}>
                  <SocialMark k={a.key} size={40} />
                  <Icon name="open_in_new" size={18} color={color.grey3} />
                </View>
                <Text numberOfLines={1} style={styles.accountHandle}>
                  {a.key === 'linkedin' ? a.handle : `@${a.handle}`}
                </Text>
                <Text numberOfLines={1} style={styles.accountSub}>
                  {a.followers ? `${fmt(a.followers)} followers` : a.name}
                </Text>
              </Press>
            ))}
          </ScrollView>
        ) : null}

        {experience.length > 0 ? (
          <Animated.View entering={FadeIn.duration(200)}>
            <Text style={styles.sectionTitle}>Campaigns</Text>
            <ScrollView horizontal scrollEnabled={experience.length > 1} showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.screen, marginTop: -8, marginBottom: -20 }} contentContainerStyle={{ paddingHorizontal: space.screen, gap: 8, paddingTop: 8, paddingBottom: 20, minWidth: '100%' }}>
              {experience.map((e) => {
                const sub = [e.active ? 'Active' : 'Past', e.posts > 0 ? count(e.posts, 'post', 'posts') : null, e.views > 0 ? `${fmt(e.views)} views` : null].filter(Boolean).join(' · ');
                return (
                  <View key={e.id} accessibilityLabel={`${e.name}, ${sub}`} style={[styles.exp, experience.length === 1 ? { flex: 1, maxWidth: '100%' } : null]}>
                    <CompanyMark companyId={e.id} name={e.name} logoPath={e.logo_path} size={42} radius={12} />
                    <View style={{ flexShrink: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={styles.expName}>
                        {e.name}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <View style={{ width: 7, height: 7, borderRadius: radius.pill, backgroundColor: e.active ? color.green : color.grey3 }} />
                        <Text numberOfLines={1} style={styles.expSub}>
                          {sub}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </Animated.View>
        ) : null}

        {videos.length > 0 ? (
          <View>
            <Text style={styles.sectionTitle}>Videos</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {videos.map((url) => (
                <VideoTile key={url} url={url} ratio={4 / 5} onPress={() => (tap(), void openVideo(url))} />
              ))}
              {Array.from({ length: 3 - videos.length }, (_, i) => (
                <View key={i} style={{ flex: 1 }} />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  round: { width: 36, height: 36, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  photo: { padding: 4, borderRadius: radius.pill, backgroundColor: color.card, ...shadow.card },
  name: { marginTop: 12, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' },
  facts: { marginTop: 2, fontSize: 15, lineHeight: 20, fontWeight: '500', color: color.grey4, textAlign: 'center' },
  bio: { marginTop: 12, maxWidth: 330, fontSize: 16, lineHeight: 22, fontWeight: '400', color: color.ink, textAlign: 'center' },
  niches: { marginTop: 16, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  niche: { height: 34, paddingLeft: 11, paddingRight: 13, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6 },
  nicheLabel: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
  why: { marginTop: 20, paddingVertical: 16, paddingHorizontal: 18, backgroundColor: color.blueTint, borderRadius: radius.card },
  whyLabel: { fontSize: 13, lineHeight: 17, fontWeight: '700', color: color.blueDeep },
  whyText: { marginTop: 4, fontSize: 17, lineHeight: 24, fontWeight: '500', color: color.ink },
  card: { marginTop: 20, backgroundColor: color.card, borderRadius: radius.card, overflow: 'hidden', ...shadow.card },
  figureCell: { flex: 1, alignItems: 'center' },
  figureRule: { borderLeftWidth: 1, borderLeftColor: color.grey1 },
  figure: { fontSize: 24, lineHeight: 29, fontWeight: '800', letterSpacing: -0.4, color: color.ink, fontVariant: ['tabular-nums'] },
  figureLabel: { marginTop: 1, fontSize: 13, lineHeight: 16, fontWeight: '500', color: color.grey4 },
  // The rail runs to the screen edges and keeps room for the tiles' shadows.
  rail: { marginHorizontal: -space.screen, marginTop: 12, marginBottom: -20 },
  railIn: { paddingHorizontal: space.screen, gap: 8, paddingTop: 8, paddingBottom: 20, minWidth: '100%' },
  account: { flexGrow: 1, flexBasis: 150, minWidth: 150, maxWidth: 240, height: 120, padding: 14, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  accountTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  accountHandle: { marginTop: 'auto', fontSize: 16, lineHeight: 20, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  accountSub: { marginTop: 1, fontSize: 13, lineHeight: 17, fontWeight: '500', color: color.grey4 },
  sectionTitle: { marginTop: 24, marginBottom: 10, fontSize: 18, lineHeight: 23, fontWeight: '800', letterSpacing: -0.3, color: color.ink },
  exp: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 190, maxWidth: 260, paddingVertical: 11, paddingLeft: 11, paddingRight: 10, backgroundColor: color.card, borderRadius: radius.card, ...shadow.card },
  expName: { fontSize: 16, lineHeight: 20, fontWeight: '700', color: color.ink },
  expSub: { marginTop: 1, fontSize: 13, lineHeight: 17, fontWeight: '500', color: color.grey4 },
});
