// Creator setup: what a creator does before the first post. It stands in for
// Home until every step is done. Each step is a card with its own picture and
// colour, a title and one short line saying why; the one to do now carries a
// blue Start, the ones after it are locked, the ones done wear a green check.
import { useEffect, useRef, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn } from 'react-native-reanimated';

import { warmupLeftLabel, type SetupState } from '../../../../lib/setup';
import { color, radius, shadow, space, text, tone as tones, type Tone } from '../../../../theme/v2';
import { CountChip, Progress } from '../../../admin/v2/setup/ManagerSetup';
import { Chip, Icon, Press, Skeleton, useTabBarInset, type IconName } from '../../../v2';
import { LoadError } from '../LoadError';

export type SetupStepKey = 'profile' | 'legal' | 'agreement' | 'call' | 'made' | 'warmed' | 'submit' | 'connect' | 'bank' | 'campaign';

export type SetupStep = {
  key: SetupStepKey;
  icon: IconName;
  tone: Tone;
  title: string;
  /** One short line: why this step. */
  body: string;
  done: boolean;
  /** Sent, and now with someone else (a review, an email to open). */
  waiting?: boolean;
  waitingLabel?: string;
  /** Can be done at any point, whatever is still open before it. */
  anytime?: boolean;
  /** What the step's button says on the campaign path. */
  cta?: string;
};

/** The last step, worded for a campaign on one platform or two. */
const submitStep = (feeds: number) => (feeds === 1 ? { ...STEP.submit, title: 'Upload your feed', body: 'Add a screen recording' } : STEP.submit);

const STEP = {
  profile: { key: 'profile', icon: 'person', tone: 'purple', title: 'Complete your profile', body: 'Brands see it before they pick you' },
  legal: { key: 'legal', icon: 'badge', tone: 'amber', title: 'Add legal details', body: 'Asked once, so you can be paid' },
  agreement: { key: 'agreement', icon: 'description', tone: 'blue', title: 'Sign your agreement', body: 'What you make and what you earn', cta: 'Sign' },
  campaign: { key: 'campaign', icon: 'storefront', tone: 'blue', title: 'Apply for your first campaign', body: 'Pick a brand you like' },
  call: { key: 'call', icon: 'calendar_today', tone: 'purple', title: 'Book a call', body: 'Meet the Noni team', cta: 'Pick a time' },
  made: { key: 'made', icon: 'person_add', tone: 'pink', title: 'Make and connect your accounts', body: 'A new TikTok and Instagram', cta: 'Start' },
  warmed: { key: 'warmed', icon: 'local_fire_department', tone: 'amber', title: 'Warm them up', body: 'Get them ready for your first post', cta: 'Start' },
  submit: { key: 'submit', icon: 'send', tone: 'green', title: 'Upload your feeds', body: 'Add a screen recording of each', cta: 'Start' },
  connect: { key: 'connect', icon: 'link', tone: 'blue', title: 'Connect your accounts', body: 'Your TikTok and Instagram', cta: 'Connect' },
  bank: { key: 'bank', icon: 'payments', tone: 'green', title: 'Connect your bank', body: 'Where your pay is sent' },
} as const satisfies Record<SetupStepKey, Omit<SetupStep, 'done'>>;

/** Done once, whatever campaigns come after: the profile, legal details and the bank. */
export function personSteps(state: SetupState): SetupStep[] {
  const steps: SetupStep[] = [];
  if (state.full) {
    steps.push({ ...STEP.profile, done: state.profile === 'done' });
    steps.push({ ...STEP.legal, done: state.legal === 'done' });
  }
  // The bank never holds posting back, so it is open from the moment legal details are in.
  steps.push({ ...STEP.bank, done: state.bank === 'done', waiting: state.bank === 'in_review', waitingLabel: 'Check your email', anytime: state.legal === 'done' });
  return steps;
}

/** What a campaign asks for before the first post in it, in the order it is done. */
export function campaignSteps(state: SetupState, submitting = false): SetupStep[] {
  const steps: SetupStep[] = [];
  // Brought in by the company: they have their accounts, so signing and connecting is all.
  if (state.invited) {
    if (state.agreement !== null) steps.push({ ...STEP.agreement, done: state.agreement === 'done' });
    steps.push({ ...STEP.connect, done: state.connect === 'done' && state.warmup === 'done' });
    return steps;
  }
  // Signed stays on the path, ticked, with the call beside it.
  if (state.agreement !== null) steps.push({ ...STEP.agreement, done: state.agreement === 'done' });
  if (state.full || state.agreement !== null) steps.push({ ...STEP.call, done: state.call === 'done' });
  // Ticked once both are linked, not when the guide is closed.
  steps.push({ ...STEP.made, done: state.made === 'done' && state.connect === 'done' });
  // Through the 48 hours the step waits with what is left; Upload your feeds stays locked behind it.
  steps.push({ ...STEP.warmed, done: state.warmed === 'done', waiting: state.warmed === 'in_review', waitingLabel: state.warmupEndsAt ? warmupLeftLabel(state.warmupEndsAt) : undefined });
  // While the recordings are still uploading there is no review yet, so the step would read as open.
  const proof = submitting ? 'in_review' : state.warmup;
  steps.push({ ...submitStep(state.feeds), done: proof === 'done', waiting: proof === 'in_review', ...(submitting ? { waitingLabel: 'Sending' } : {}) });
  return steps;
}

/** The same path before the agreement is signed: only signing is open. A company's invite skips to connecting. */
export function offeredSteps(invited = false, feeds = 2): SetupStep[] {
  const path = invited ? [STEP.agreement, STEP.connect] : [STEP.agreement, STEP.call, STEP.made, STEP.warmed, submitStep(feeds)];
  return path.map((s) => ({ ...s, done: false }));
}

/** Everything between the creator and a post in this campaign. */
export function postingSteps(state: SetupState): SetupStep[] {
  return [...personSteps(state).filter((s) => s.key !== 'bank'), ...campaignSteps(state)];
}

/** Before any campaign: the profile, legal details, the bank and the call, then the way to a first campaign. */
export function starterSteps(s: { profileReady: boolean; legalReady: boolean; bank: 'todo' | 'in_review' | 'done'; call: boolean; campaign: 'none' | 'applied' | 'offered' }): SetupStep[] {
  // Campaigns open with the profile and legal details: a bank email still unopened never holds them back.
  const open = s.profileReady && s.legalReady;
  return [
    { ...STEP.profile, done: s.profileReady },
    { ...STEP.legal, done: s.legalReady },
    { ...STEP.bank, done: s.bank === 'done', waiting: s.bank === 'in_review', waitingLabel: 'Check your email' },
    // A bank email still unopened never holds the call back.
    { ...STEP.call, done: s.call, anytime: open },
    s.campaign === 'offered' ? { ...STEP.agreement, body: 'A brand said yes', done: false, anytime: open } : { ...STEP.campaign, done: false, waiting: s.campaign === 'applied', waitingLabel: 'Applied', anytime: open },
  ];
}

const TILE = 52;

/** One step. Nothing springs or jumps when it changes: finishing one is a tick in the hand and a green check. */
function SetupCard({ step, next, locked, onPress }: { step: SetupStep; next: boolean; locked: boolean; onPress: () => void }) {
  const wasDone = useRef(step.done);
  useEffect(() => {
    if (step.done && !wasDone.current) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    wasDone.current = step.done;
  }, [step.done]);
  const t = tones[step.tone];
  const state = step.done ? 'done' : step.waiting ? 'in review' : locked ? 'locked' : 'to do';
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`${step.title}, ${state}`}
      disabled={locked || step.done}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, marginBottom: space.cardGap, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card }}
    >
      <View style={{ width: TILE, height: TILE, borderRadius: 16, backgroundColor: step.done ? color.greenTint : locked ? color.grey1 : t.tint, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={step.done ? 'check' : step.icon} size={step.done ? 28 : 26} weight={step.done ? 700 : undefined} color={step.done ? color.green : locked ? color.grey3 : t.fg} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {/* Titles and their line are never cut off: they wrap. */}
        <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2, color: locked || step.done ? color.grey4 : color.ink }}>
          {step.title}
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 19, fontWeight: '500', color: locked ? color.grey3 : color.grey4 }}>
          {step.done ? 'Done' : step.body}
        </Text>
      </View>
      {step.done ? null : step.waiting ? (
        <Chip small tone="amber" label={step.waitingLabel ?? 'In review'} style={{ alignSelf: 'center' }} />
      ) : locked ? (
        <Icon name="lock" size={18} color={color.grey3} />
      ) : next ? (
        <View style={{ height: 34, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: color.white }}>Start</Text>
        </View>
      ) : (
        <Icon name="chevron_right" size={22} color={color.blue} />
      )}
    </Press>
  );
}

export interface SetupChecklistProps {
  header: ReactNode;
  /** Which campaign the list is for, when the creator is in more than one. */
  context?: ReactNode;
  /** Null while loading. */
  steps: SetupStep[] | null;
  failed?: boolean;
  retrying?: boolean;
  onRetry?: () => void;
  onStep: (key: SetupStepKey) => void;
  /** A notice above the steps (an upload that did not send). */
  notice?: { title: string; body: string; onPress: () => void } | null;
}

export function SetupChecklist({ header, context, steps, failed = false, retrying = false, onRetry, onStep, notice }: SetupChecklistProps) {
  const barInset = useTabBarInset();
  const done = steps ? steps.filter((s) => s.done).length : 0;
  // A step in review holds the place: nothing after it opens until it comes back.
  const nextKey = steps?.find((s) => !s.done)?.key;
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical={false}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: barInset }}
    >
      {header}
      {context ? <View style={{ paddingTop: 12 }}>{context}</View> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 8, paddingBottom: 8 }}>
        <Text style={text.title}>Get set up</Text>
        {steps?.length ? <CountChip done={done} total={steps.length} /> : null}
      </View>

      {steps === null ? (
        failed ? (
          <View style={{ marginTop: 24 }}>
            <LoadError title="Could not load your setup" retrying={retrying} onRetry={() => onRetry?.()} />
          </View>
        ) : (
          <View style={{ marginTop: 32 }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} h={80} />
            ))}
          </View>
        )
      ) : (
        <Animated.View entering={FadeIn.duration(220)}>
          <Progress share={steps.length ? done / steps.length : 0} />
          {notice ? (
            <Press
              accessibilityRole="button"
              accessibilityLabel={`${notice.title}. ${notice.body}`}
              onPress={notice.onPress}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: space.cardGap, borderRadius: radius.card, backgroundColor: color.pinkTint }}
            >
              <Icon name="error" size={20} color={color.pink} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={[text.body, { fontWeight: '700', color: color.pink }]}>{notice.title}</Text>
                <Text style={[text.meta, { color: color.pink }]}>{notice.body}</Text>
              </View>
              <Icon name="refresh" size={20} color={color.pink} />
            </Press>
          ) : null}
          {steps.map((s) => (
            <SetupCard
              key={s.key}
              step={s}
              next={s.key === nextKey}
              // A step in review stays open so its status can be read.
              locked={!s.done && s.key !== nextKey && !s.anytime}
              onPress={() => onStep(s.key)}
            />
          ))}
        </Animated.View>
      )}
    </ScrollView>
  );
}
