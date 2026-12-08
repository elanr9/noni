// Onboarding: what a manager does before a campaign can run. It stands in for
// the Review tab until every step is done, and is built like it: the company
// pill, the title with a count chip, then a numbered card a step, done in order: the next one
// wears a blue number and every one after it is locked. A card opens its action directly: the photo picker, the template,
// a new post that first says what its format is, General for the first message, the invite sheet.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Modal, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { inviteCreator } from '../../../../lib/admin-api';
import { useAuth } from '../../../../lib/auth';
import { uploadMyAvatar } from '../../../../lib/creator-settings-api';
import { fetchManagerSetupState, managerSetupDone, markCreatorInvited, markManagerSetupComplete, type ManagerSetupState } from '../../../../lib/setup';
import { color, motion, radius, text } from '../../../../theme/v2';
import { Button, Card, Chip, Icon, Sheet, Skeleton, type IconName } from '../../../v2';
import { useAvatarPicker } from '../../../v2/AvatarCropper';
import { toast } from '../../../v2/Toast';
import { Celebration } from '../newbrief/Celebration';
import { InvitePersonSheet } from '../review/InviteCreatorsSheet';

/** `waiting`: the step is sent and someone else has it now (a review); it shows a clock and holds the ones after it. */
export type Step = { key: string; icon: IconName; title: string; done: boolean; waiting?: boolean; waitingLabel?: string; onPress: () => void };

const DISC = 40;

const BURST_COLORS = [color.blue, '#FFD60A', color.green, '#FF2D78', '#7E3BFF'];
const BURST_PIECES = 12;
const BURST_EASE = Easing.bezier(0.2, 0.8, 0.3, 1);

/** One piece of the burst, thrown out from the disc and faded. */
function Piece({ i }: { i: number }) {
  const t = useSharedValue(0);
  const angle = (i / BURST_PIECES) * Math.PI * 2 + (i % 2 ? 0.3 : 0);
  const reach = 46 + ((i * 17) % 26);
  const dx = Math.cos(angle) * reach;
  const dy = Math.sin(angle) * reach;
  const turn = 180 + ((i * 97) % 360);
  useEffect(() => {
    t.set(withDelay((i % 4) * 25, withTiming(1, { duration: 700, easing: BURST_EASE })));
  }, [t, i]);
  const a = useAnimatedStyle(() => ({
    opacity: t.get() < 0.6 ? 1 : 1 - (t.get() - 0.6) / 0.4,
    transform: [{ translateX: dx * t.get() }, { translateY: dy * t.get() + 18 * t.get() * t.get() }, { rotate: `${turn * t.get()}deg` }, { scale: 1 - 0.4 * t.get() }],
  }));
  const size = i % 3 ? 7 : 10;
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: -size / 2, top: -size / 2, width: size, height: size, borderRadius: i % 2 ? 999 : 2, backgroundColor: BURST_COLORS[i % BURST_COLORS.length] }, a]} />;
}

/** One numbered to-do. Finishing it pops the check, throws a burst and taps the hand; the one after it then unlocks with a pop. */
export function StepCard({ step, n, next, locked }: { step: Step; n: number; next: boolean; locked: boolean }) {
  const wasDone = useRef(step.done);
  const wasNext = useRef(next);
  const disc = useSharedValue(1);
  const card = useSharedValue(1);
  /** Counts up on each finish, so the burst plays again from the start. */
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    if (step.done && !wasDone.current) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      disc.set(withSequence(withTiming(0.8, { duration: 90 }), withSpring(1, { stiffness: 320, damping: 18 })));
      card.set(withSequence(withTiming(1.015, { duration: 130, easing: motion.ease }), withTiming(1, { duration: 220, easing: motion.ease })));
      setBurst((n) => n + 1);
    }
    wasDone.current = step.done;
  }, [step.done, disc, card]);

  // Its turn: the number pops as the lock comes off, just after the step before it lands.
  useEffect(() => {
    if (next && !wasNext.current) disc.set(withDelay(420, withSequence(withTiming(1.12, { duration: 140, easing: motion.ease }), withTiming(1, { duration: 220, easing: motion.ease }))));
    wasNext.current = next;
  }, [next, disc]);

  const discStyle = useAnimatedStyle(() => ({ transform: [{ scale: disc.get() }] }));
  const cardStyle = useAnimatedStyle(() => ({ transform: [{ scale: card.get() }] }));

  return (
    <Animated.View style={[{ zIndex: burst ? 2 : 0 }, cardStyle]}>
      <Card
        onPress={locked ? undefined : step.onPress}
        pad={0}
        accessibilityLabel={step.done ? `${n}. ${step.title}, done` : step.waiting ? `${n}. ${step.title}, in review` : locked ? `${n}. ${step.title}, locked` : `${n}. ${step.title}`}
        style={{ paddingVertical: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: locked ? 0.55 : 1 }}
      >
        <Animated.View style={[{ width: DISC, height: DISC, borderRadius: radius.pill, backgroundColor: step.done ? color.greenTint : step.waiting ? color.amberTint : next ? color.blue : color.grey1, alignItems: 'center', justifyContent: 'center' }, discStyle]}>
          {step.done ? (
            <Icon name="check" size={22} weight={700} color={color.green} />
          ) : step.waiting ? (
            <Icon name="schedule" size={22} color={color.amber} />
          ) : (
            <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '800', color: next ? color.white : color.grey4, fontVariant: ['tabular-nums'] }}>{n}</Text>
          )}
        </Animated.View>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={{ flex: 1, minWidth: 0, fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: step.done || locked ? color.grey4 : color.ink }}
        >
          {step.title}
        </Text>
        {step.done ? null : step.waiting ? <Chip small tone="amber" label={step.waitingLabel ?? 'In review'} style={{ alignSelf: 'center' }} /> : <Icon name={locked ? 'lock' : 'chevron_right'} size={locked ? 18 : 22} color={locked ? color.grey3 : color.blue} />}
      </Card>
      {burst ? (
        // Centred on the disc, above the card so nothing clips it.
        <View key={burst} pointerEvents="none" style={{ position: 'absolute', left: 16 + DISC / 2, top: '50%', marginTop: -6 }}>
          {Array.from({ length: BURST_PIECES }, (_, i) => (
            <Piece key={i} i={i} />
          ))}
        </View>
      ) : null}
    </Animated.View>
  );
}

/** How far along: a blue bar that slides as steps get done. */
export function Progress({ share }: { share: number }) {
  const at = useSharedValue(share);
  useEffect(() => {
    // A plain slide: no spring, so the bar never runs past where it lands.
    at.set(withTiming(share, { duration: 420, easing: motion.ease }));
  }, [share, at]);
  const fill = useAnimatedStyle(() => ({ width: `${Math.min(1, Math.max(0.04, at.get())) * 100}%` }));
  return (
    <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: color.grey2, overflow: 'hidden', marginTop: 8, marginBottom: 16 }}>
      <Animated.View style={[{ height: 8, borderRadius: radius.pill, backgroundColor: color.blue }, fill]} />
    </View>
  );
}

/** The count chip, popped each time it goes up. */
export function CountChip({ done, total }: { done: number; total: number }) {
  const was = useRef(done);
  const scale = useSharedValue(1);
  useEffect(() => {
    if (done > was.current) scale.set(withDelay(160, withSequence(withTiming(1.1, { duration: 140, easing: motion.ease }), withTiming(1, { duration: 220, easing: motion.ease }))));
    was.current = done;
  }, [done, scale]);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return <Animated.View style={[{ marginTop: 4 }, a]}>{done === total ? <Chip icon="check" tone="green" label="All done" /> : <Chip label={`${done} of ${total}`} />}</Animated.View>;
}

export function ManagerSetup() {
  const router = useRouter();
  const { profile, managerAccess, permissions, refreshProfile } = useAuth();
  const [state, setState] = useState<ManagerSetupState | null>(null);
  const [sheet, setSheet] = useState<'invite' | 'photo' | null>(null);
  /** The list has been on screen once, so a step that finishes now is seen finishing. */
  const loaded = useRef(false);
  /** Every step is done: the closing screen is up. */
  const [finale, setFinale] = useState(false);
  /** The cropped picture waiting in the preview sheet. */
  const [photo, setPhoto] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const companyId = profile?.active_company_id ?? null;
  const meId = profile?.id ?? null;
  const answers = profile?.onboarding_answers ?? null;
  const hasPhoto = !!profile?.avatar_path;
  const needsCreators = managerAccess.inviteCreators;
  const needsTemplate = permissions.edit_account_template;

  /** Retires the list: the tab layout reads this flag off the profile and Review takes its place. */
  const retire = useCallback(async () => {
    if (!companyId || !meId) return;
    await markManagerSetupComplete(meId, companyId).catch(() => undefined);
    await refreshProfile();
  }, [companyId, meId, refreshProfile]);

  const refresh = useCallback(async () => {
    if (!companyId || !meId) return;
    const next = await fetchManagerSetupState(companyId, answers, meId).catch(() => null);
    if (!next) return;
    const watched = loaded.current;
    loaded.current = true;
    setState(next);
    if (managerSetupDone(next, { creators: needsCreators, template: needsTemplate }, hasPhoto)) {
      // The last step was finished in front of the person: the big screen comes up, and its button retires the list.
      if (watched) {
        // A beat first: the step's own check lands, and a sheet that is closing gets out of the way.
        setTimeout(() => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          setFinale(true);
        }, 700);
        return;
      }
      await retire();
    }
  }, [companyId, meId, answers, hasPhoto, needsCreators, needsTemplate, retire]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const avatar = useAvatarPicker();
  /** The circle crop, then the preview sheet: nothing saves until Save. */
  const pickPhoto = async () => {
    const uri = await avatar.pick().catch(() => null);
    if (!uri) return;
    setPhoto(uri);
    setSheet('photo');
  };

  const savePhoto = async () => {
    if (!companyId || !meId || !photo || uploading) return;
    setUploading(true);
    try {
      await uploadMyAvatar(companyId, meId, photo);
      await refreshProfile();
      setSheet(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't upload. Try again.");
    } finally {
      setUploading(false);
    }
  };

  const steps: Step[] =
    state === null
      ? []
      : [
          { key: 'photo', icon: 'photo_camera', title: 'Profile photo', done: hasPhoto, onPress: () => void pickPhoto() },
          ...(needsTemplate && state.showTemplate ? [{ key: 'template', icon: 'list_alt' as IconName, title: 'Account template', done: state.template, onPress: () => router.push('/(admin)/account-template') }] : []),
          // Before the posts: creators always have a format to copy, from the campaign's first day.
          ...(state.showReferences ? [{ key: 'references', icon: 'movie' as IconName, title: 'Add 5 reference videos', done: state.references, onPress: () => router.push('/(admin)/reference-videos' as never) }] : []),
          { key: 'guided', icon: 'format_list_numbered', title: 'Make your first guided post', done: state.guided, onPress: () => router.push({ pathname: '/(admin)/new-brief', params: { slot: 'new', kind: 'Guided' } }) },
          { key: 'outline', icon: 'segment', title: 'Make your first outline post', done: state.outline, onPress: () => router.push({ pathname: '/(admin)/new-brief', params: { slot: 'new', kind: 'Outline' } }) },
          {
            key: 'message',
            icon: 'send',
            title: 'Send your first message',
            done: state.message,
            // Straight into General when it is there: the first message needs no one picked.
            onPress: () => (state.generalChatId ? router.push({ pathname: '/(admin)/messages/[chatId]', params: { chatId: state.generalChatId } }) : router.push('/(admin)/(tabs)/messages')),
          },
          ...(needsCreators && state.showCreators ? [{ key: 'creators', icon: 'person_add' as IconName, title: 'Invite a creator', done: state.creators, onPress: () => setSheet('invite') }] : []),
        ];
  const done = steps.filter((s) => s.done).length;
  const nextKey = steps.find((s) => !s.done)?.key;

  return (
    <View style={{ flex: 1, paddingHorizontal: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 14, paddingBottom: 8 }}>
        <Text style={text.title}>Onboarding</Text>
        {steps.length ? <CountChip done={done} total={steps.length} /> : null}
      </View>
      {state === null ? (
        <View style={{ marginTop: 32 }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} h={80} />
          ))}
        </View>
      ) : (
        <>
          <Progress share={steps.length ? done / steps.length : 0} />
          {steps.map((s, i) => (
            <StepCard key={s.key} step={s} n={i + 1} next={s.key === nextKey} locked={!s.done && s.key !== nextKey} />
          ))}
        </>
      )}
      <Sheet
        open={sheet === 'photo'}
        onClose={() => setSheet(null)}
        title="Profile photo"
        footer={
          <>
            <Button variant="secondary" label="Change" disabled={uploading} onPress={() => void pickPhoto()} />
            <Button label={uploading ? 'Saving' : 'Save'} disabled={uploading} onPress={() => void savePhoto()} />
          </>
        }
      >
        <View style={{ alignItems: 'center', paddingVertical: 12 }}>
          {photo ? <Image source={{ uri: photo }} style={{ width: 200, height: 200, borderRadius: radius.pill, backgroundColor: color.grey1 }} /> : null}
          {/* How it sits next to a name, at the size the app shows it. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 20 }}>
            {photo ? <Image source={{ uri: photo }} style={{ width: 36, height: 36, borderRadius: radius.pill, backgroundColor: color.grey1 }} /> : null}
            <Text style={text.row}>{profile?.full_name?.trim() || 'You'}</Text>
          </View>
        </View>
      </Sheet>
      <Modal visible={finale} animationType="fade" statusBarTranslucent onRequestClose={() => void retire()}>
        <View style={{ flex: 1 }}>
          {finale ? <Celebration big title="Onboarding complete!" sub="You're ready to start your UGC journey" action={{ label: 'Go to home', onPress: () => void retire() }} /> : null}
        </View>
      </Modal>
      <InvitePersonSheet
        open={sheet === 'invite'}
        onClose={() => setSheet(null)}
        title="Invite a creator"
        send={async (name, email) => {
          if (!companyId || !meId) throw new Error("Couldn't send. Try again.");
          await inviteCreator(companyId, name, email);
          await markCreatorInvited(meId, companyId).catch(() => undefined);
          await refreshProfile();
        }}
        onSent={() => void refresh()}
      />
      {avatar.element}
    </View>
  );
}
