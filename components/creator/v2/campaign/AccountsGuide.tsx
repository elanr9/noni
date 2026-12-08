// Making the new accounts a campaign asks for. First how: where in TikTok and
// in Instagram a new account is added, in one line each. Then what goes in
// them: the company's screenshot of an account that gets it right, marked as
// the example, and under it one list to copy from: the username (Another swaps
// in the next idea), the name, the bio and the link, each with its own Copy
// button that stays green once used.
import { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { color, radius, shadow, space } from '../../../../theme/v2';
import { SocialMark } from '../../../shared/SocialMark';
import { Button, Icon, Press, Screen, Skeleton } from '../../../v2';
import { Dots, GuideTitle } from './GuideParts';

export interface AccountsGuideProps {
  company: string;
  loading?: boolean;
  usernames: string[];
  names: string[];
  instagramBio: string;
  tiktokBio: string;
  /** The link for the Instagram bio; empty when the company has none. */
  link: string;
  photoUrl: string | null;
  exampleUrl: string | null;
  /** Copies and says so. */
  onCopy: (value: string) => void;
  onSavePhoto: () => void;
  savingPhoto?: boolean;
  photoSaved?: boolean;
  onBack: () => void;
  onDone: () => void;
  busy?: boolean;
  /** Dev preview: the page it opens on, 0 or 1. */
  startPage?: number;
}

/** The example's box, width over height: the top of a profile, as the company sees it on its Account template. */
const BOX = 3 / 2;
const BOX_WIDEST = 3;

/** The company's screenshot of an account that gets it right, pinned to its top where the name and bio sit. */
function ExampleShot({ url }: { url: string }) {
  const [aspect, setAspect] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    Image.getSize(
      url,
      (w, h) => {
        if (live && w > 0 && h > 0) setAspect(w / h);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [url]);
  const box = aspect ? Math.min(BOX_WIDEST, Math.max(BOX, aspect)) : BOX;
  return (
    <View style={[styles.shot, { aspectRatio: box }]}>
      <Image source={{ uri: url }} style={{ position: 'absolute', top: 0, left: 0, width: '100%', aspectRatio: aspect ?? BOX }} />
    </View>
  );
}

/** No screenshot yet: the profile drawn from what there is to copy. */
function ProfileMock({ photoUrl, name, username, bio, link }: { photoUrl: string | null; name: string; username: string; bio: string; link: string }) {
  return (
    <View style={styles.mock}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        {photoUrl ? <Image source={{ uri: photoUrl }} style={styles.mockPhoto} /> : <View style={[styles.mockPhoto, { backgroundColor: color.grey2, alignItems: 'center', justifyContent: 'center' }]}><Icon name="person" size={30} color={color.grey3} /></View>}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={2} style={styles.mockName}>{name}</Text>
          <Text numberOfLines={1} style={styles.mockHandle}>{`@${username}`}</Text>
        </View>
      </View>
      {bio ? <Text numberOfLines={3} style={[styles.mockBio, { marginTop: 12 }]}>{bio}</Text> : null}
      {link ? <Text numberOfLines={1} style={styles.mockLink}>{link.replace(/^https?:\/\//, '')}</Text> : null}
    </View>
  );
}

/** Where a new account is added in one app, in a line. */
function HowRow({ mark, app, path, first = false }: { mark: React.ReactNode; app: string; path: string; first?: boolean }) {
  return (
    <View accessible accessibilityLabel={`${app}: ${path}`} style={[styles.item, first ? null : styles.itemRule]}>
      {mark}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.itemLabel}>{app}</Text>
        <Text style={[styles.value, { marginTop: 1, fontSize: 15, lineHeight: 20 }]}>{path}</Text>
      </View>
    </View>
  );
}

/** One thing to paste: what it is, the value and its Copy button. The value and the button both copy; the button stays green once it has. */
function CopyItem({ label, value, show, copied, first = false, onPress, onAnother }: { label: string; value: string; show?: string; copied: boolean; first?: boolean; onPress: () => void; onAnother?: () => void }) {
  return (
    <View style={[styles.item, first ? null : styles.itemRule]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={styles.itemLabel}>{label}</Text>
          {onAnother ? (
            <Press accessibilityRole="button" onPress={onAnother} hitSlop={12}>
              <Text style={styles.another}>Another</Text>
            </Press>
          ) : null}
        </View>
        <Press accessible={false} onPress={onPress}>
          <Text style={styles.value}>{show ?? value}</Text>
        </Press>
      </View>
      <Press accessibilityRole="button" accessibilityLabel={`Copy ${label.toLowerCase()}`} accessibilityState={{ selected: copied }} onPress={onPress} hitSlop={8} style={[styles.pill, copied ? { backgroundColor: color.green } : null]}>
        <Icon name={copied ? 'check' : 'content_copy'} size={16} weight={copied ? 700 : 500} color={copied ? color.white : color.blueDeep} />
        <Text style={[styles.pillText, copied ? { color: color.white } : null]}>{copied ? 'Copied' : 'Copy'}</Text>
      </Press>
    </View>
  );
}

export function AccountsGuide({ company, loading = false, usernames, names, instagramBio, tiktokBio, link, photoUrl, exampleUrl, onCopy, onSavePhoto, savingPhoto = false, photoSaved = false, onBack, onDone, busy = false, startPage = 0 }: AccountsGuideProps) {
  const bio = instagramBio || tiktokBio;
  const twoBios = !!instagramBio && !!tiktokBio && instagramBio !== tiktokBio;
  const [i, setI] = useState(Math.min(Math.max(startPage, 0), 1));
  /** Every value copied so far, so the creator sees what is left. */
  const [copied, setCopied] = useState<string[]>([]);
  const [pick, setPick] = useState(0);
  const last = i >= 1;
  const picks = usernames.slice(0, 3);
  const username = picks[pick % Math.max(picks.length, 1)] ?? '';
  const name = names[0] ?? '';
  const shownLink = link.replace(/^https?:\/\//, '');

  const copy = (value: string) => {
    setCopied((had) => (had.includes(value) ? had : [...had, value]));
    onCopy(value);
  };
  const has = (value: string) => copied.includes(value);

  return (
    <Screen
      back={() => (i === 0 ? onBack() : setI(0))}
      center={<Dots count={2} at={i} />}
      footer={<Button label={last ? (busy ? 'Opening' : 'Connect my accounts') : 'Next'} icon={last ? 'link' : undefined} disabled={busy || loading} onPress={() => (last ? onDone() : setI(1))} />}
    >
      <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical={false} contentContainerStyle={{ paddingHorizontal: space.screen, paddingTop: 4, paddingBottom: 8 }}>
        {loading ? (
          <>
            <Skeleton h={150} />
            <Skeleton h={60} />
            <Skeleton h={60} />
          </>
        ) : !last ? (
          <Animated.View key="intro" entering={FadeIn.duration(200)}>
            <View style={styles.apps}>
              <SocialMark k="tiktok" size={92} />
              <SocialMark k="instagram" size={92} />
            </View>
            <GuideTitle center meta={`One TikTok and one Instagram, only for ${company}`}>Make 2 new accounts</GuideTitle>
            <View style={[styles.list, { marginTop: 20 }]}>
              <HowRow first mark={<SocialMark k="tiktok" size={34} />} app="TikTok" path="Profile, tap your name, Add account" />
              <HowRow mark={<SocialMark k="instagram" size={34} />} app="Instagram" path="Profile, tap your username, Add account" />
              <HowRow mark={<View style={styles.howIcon}><Icon name="content_copy" size={18} color={color.blueDeep} /></View>} app="Then" path="Fill both in with the info on the next page" />
            </View>
          </Animated.View>
        ) : (
          <Animated.View key="copy" entering={FadeIn.duration(200)}>
            <View>
              {exampleUrl ? <ExampleShot url={exampleUrl} /> : <ProfileMock photoUrl={photoUrl} name={name} username={username} bio={bio} link={link} />}
              {/* Said on the picture itself, so it is never read as their own account. */}
              {exampleUrl ? (
                <View pointerEvents="none" style={styles.exampleTag}>
                  <Text style={styles.exampleTagText}>Example account</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.listTitle}>Copy this into both accounts</Text>
            <View style={[styles.list, { marginTop: 8 }]}>
              {username ? <CopyItem first label="Username" value={username} show={`@${username}`} copied={has(username)} onPress={() => copy(username)} onAnother={picks.length > 1 ? () => setPick((n) => (n + 1) % picks.length) : undefined} /> : null}
              {name ? <CopyItem first={!username} label="Name" value={name} copied={has(name)} onPress={() => copy(name)} /> : null}
              {twoBios ? (
                <>
                  <CopyItem label="Instagram bio" value={instagramBio} copied={has(instagramBio)} onPress={() => copy(instagramBio)} />
                  <CopyItem label="TikTok bio" value={tiktokBio} copied={has(tiktokBio)} onPress={() => copy(tiktokBio)} />
                </>
              ) : bio ? (
                <CopyItem label="Bio" value={bio} copied={has(bio)} onPress={() => copy(bio)} />
              ) : null}
              {link ? <CopyItem label="Link in bio" value={link} show={shownLink} copied={has(link)} onPress={() => copy(link)} /> : null}
              {photoUrl ? (
                <Press accessibilityRole="button" accessibilityLabel="Save photo" disabled={savingPhoto} onPress={onSavePhoto} style={[styles.item, styles.itemRule]}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.itemLabel}>Photo</Text>
                    <Image source={{ uri: photoUrl }} style={styles.photo} />
                  </View>
                  <View style={[styles.pill, photoSaved ? { backgroundColor: color.green } : null]}>
                    <Icon name={photoSaved ? 'check' : 'download'} size={16} weight={photoSaved ? 700 : 500} color={photoSaved ? color.white : color.blueDeep} />
                    <Text style={[styles.pillText, photoSaved ? { color: color.white } : null]}>{savingPhoto ? 'Saving' : photoSaved ? 'Saved' : 'Save'}</Text>
                  </View>
                </Press>
              ) : null}
            </View>
          </Animated.View>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  apps: { flexDirection: 'row', justifyContent: 'center', gap: 20, paddingTop: 36, paddingBottom: 8 },
  howIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' },
  exampleTag: { position: 'absolute', top: 10, left: 10, height: 26, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: color.ink, justifyContent: 'center' },
  exampleTagText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: color.white },
  listTitle: { marginTop: 16, marginLeft: 4, fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.ink },
  shot: { width: '100%', borderRadius: 24, backgroundColor: color.card, overflow: 'hidden', ...shadow.card },
  mock: { padding: 16, borderRadius: 24, backgroundColor: color.card, ...shadow.card },
  mockPhoto: { width: 68, height: 68, borderRadius: radius.pill },
  mockName: { fontSize: 18, lineHeight: 23, fontWeight: '800', letterSpacing: -0.3, color: color.ink },
  mockHandle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.grey4 },
  mockBio: { fontSize: 15, lineHeight: 21, color: color.ink },
  mockLink: { marginTop: 2, fontSize: 15, lineHeight: 21, fontWeight: '600', color: color.blueDeep },
  list: { marginTop: 12, paddingLeft: 18, paddingRight: 14, borderRadius: 24, backgroundColor: color.card, ...shadow.card },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  itemRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.grey2 },
  itemLabel: { fontSize: 13, lineHeight: 17, fontWeight: '600', color: color.grey4 },
  another: { fontSize: 13, lineHeight: 17, fontWeight: '700', color: color.blueDeep },
  value: { marginTop: 3, fontSize: 16, lineHeight: 21, fontWeight: '700', letterSpacing: -0.2, color: color.ink },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minWidth: 92, height: 34, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: color.blueTint },
  pillText: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: color.blueDeep },
  photo: { marginTop: 6, width: 40, height: 40, borderRadius: radius.pill },
});
