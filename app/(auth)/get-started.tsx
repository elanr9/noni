import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GoogleMark } from '../../components/ui/GoogleMark';
import { LanguagePicker } from '../../components/marketplace/LanguagePicker';
import { BubbleMark, Wordmark } from '../../components/ui/Wordmark';
import { Button, Icon, Press, type IconName } from '../../components/v2';
import { toast } from '../../components/v2/Toast';
import {
  ASK_NAME,
  INTRO_LINES,
  applyClaim,
  applyStart,
  applyState,
  applyTurn,
  clearGuest,
  getStartedName,
  guestId,
  newGuest,
  setGetStartedName,
  type ChatAnswer,
  type ChatLine,
  type ChatProgress,
  type ChatSlot,
} from '../../lib/apply-chat';
import { LEAD_ASKS, LEAD_DONE, KIND_ANSWER, askKind, finishLead, markLeadBooked, saveLeadAnswer } from '../../lib/company-lead';
import { useAuth } from '../../lib/auth';
import { hasNoniAccount, routeAfterSignIn, signInWithGoogle } from '../../lib/auth-session';
import { isFullName, languageLabel, MAX_LANGUAGES } from '../../lib/marketplace';
import { color, motion, radius } from '../../theme/v2';
import { dialog } from '../../components/v2/Dialog';

/**
 * Get Started, the same conversation as the website's. Noni writes its hello
 * and asks their name, then company or creator.
 * - Creator: their profile, in a chat with Noni (edge function apply-chat),
 *   all before there is an account. Signing in with Google is the very last
 *   step: it saves the answers, makes their account and the app opens.
 * - Company: work email, company, website and role, saved as a lead (edge
 *   function company-lead), then a call with the founders. No account is
 *   made: ops invites the company after the call. Someone who signed in at
 *   the login screen is signed out again at the end.
 */
/**
 * kind: company or creator. lead: the company questions. call: the booking button. booked: the end of the company side.
 * closed: Noni ended the chat (a country it cannot pay in). Nothing to answer, only the way back.
 */
type Phase = 'loading' | 'name' | 'kind' | 'lead' | 'call' | 'booked' | 'google' | 'chat' | 'done' | 'closed';
/** Noni's line while it is being written: what has arrived so far, and whether more is coming. */
type Typing = { text: string; streaming: boolean; slot: string };

const BOOKING_URL = 'https://www.usenoni.app/call';
const BOOKED_RETURN = 'noni://call-booked';
const KIND_OPTIONS: { value: 'company' | 'creator'; label: string; icon: IconName }[] = [
  { value: 'company', label: KIND_ANSWER.company, icon: 'storefront' },
  { value: 'creator', label: KIND_ANSWER.creator, icon: 'videocam' },
];

const AGE_MIN = 18;
const AGE_MAX = 65;

/** Ten digits at most, from anything typed, pasted or autofilled (a leading 1 from autofill is dropped). */
function phoneDigits(raw: string): string {
  const d = raw.replace(/\D/g, '');
  return (d.length > 10 && d.startsWith('1') ? d.slice(1) : d).slice(0, 10);
}
/** (555) 123-4567 as it is typed. Never ends on punctuation, so backspace always takes a digit. */
function phoneText(d: string): string {
  if (d.length <= 3) return d ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

const LINE_TEXT = { flex: 1, fontSize: 17, lineHeight: 25, fontWeight: '500', color: color.ink } as const;

function NoniLine({ text }: { text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingRight: 24 }}>
      <View style={{ marginTop: 1 }}>
        <BubbleMark size={24} />
      </View>
      <Text style={LINE_TEXT}>{text}</Text>
    </View>
  );
}

/** One of the three dots Noni shows while it thinks: a slow breath, each a beat after the last. */
function Dot({ i }: { i: number }) {
  const o = useSharedValue(0.25);
  useEffect(() => {
    o.set(withDelay(i * 160, withRepeat(withSequence(withTiming(1, { duration: 420, easing: Easing.inOut(Easing.ease) }), withTiming(0.25, { duration: 420, easing: Easing.inOut(Easing.ease) })), -1, false)));
  }, [i, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.get() }));
  return <Animated.View style={[{ width: 7, height: 7, borderRadius: radius.pill, backgroundColor: color.grey3 }, style]} />;
}

/**
 * Noni's line as it is written. The words arrive from the server in uneven
 * bursts; this writes them out at one steady pace, a letter at a time, so the
 * line never lands in lumps. What has arrived but is not written yet is laid
 * out clear, so no word jumps to the next row as it fills in. `onDone` fires
 * once the whole line is out.
 */
function TypedLine({ text, streaming, onDone }: { text: string; streaming: boolean; onDone: () => void }) {
  const [n, setN] = useState(0);
  const done = useRef(onDone);
  const fired = useRef(false);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (n >= text.length) {
      if (!streaming && !fired.current) {
        fired.current = true;
        done.current();
      }
      return;
    }
    // A long way behind, it writes a little faster; it never jumps.
    const behind = text.length - n;
    const step = behind > 90 ? 3 : behind > 40 ? 2 : 1;
    const timer = setTimeout(() => setN((at) => Math.min(text.length, at + step)), 18);
    return () => clearTimeout(timer);
  }, [n, text, streaming]);
  return (
    <Animated.View entering={FadeIn.duration(220)} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingRight: 24 }}>
      <View style={{ marginTop: 1 }}>
        <BubbleMark size={24} />
      </View>
      {text ? (
        <Text accessibilityLabel={text} style={LINE_TEXT}>
          {text.slice(0, n)}
          <Text style={{ color: 'transparent' }}>{text.slice(n)}</Text>
        </Text>
      ) : (
        <View style={{ height: 25, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Dot i={0} />
          <Dot i={1} />
          <Dot i={2} />
        </View>
      )}
    </Animated.View>
  );
}

/**
 * The answer controls under the chat. Whatever is inside, the space it takes
 * opens and closes at one even pace, so the conversation above glides up to
 * make room instead of jumping.
 */
function Reveal({ children }: { children: ReactNode }) {
  const h = useSharedValue(0);
  const measured = useRef(false);
  const style = useAnimatedStyle(() => ({ height: h.get() }));
  return (
    <Animated.View style={[{ overflow: 'hidden' }, style]}>
      <View
        style={{ position: 'absolute', left: 0, right: 0, top: 0 }}
        onLayout={(e) => {
          const to = e.nativeEvent.layout.height;
          // What is there when the screen opens just takes its place; only later changes glide.
          h.set(measured.current ? withTiming(to, { duration: 320, easing: motion.tabEase }) : to);
          measured.current = true;
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}

function MyLine({ text }: { text: string }) {
  return (
    <Animated.View entering={FadeIn.duration(220)} style={{ alignSelf: 'flex-end', maxWidth: '80%', paddingVertical: 11, paddingHorizontal: 17, borderRadius: 22, backgroundColor: color.grey1 }}>
      <Text style={{ fontSize: 17, lineHeight: 24, fontWeight: '500', color: color.ink }}>{text}</Text>
    </Animated.View>
  );
}

/** An answer to tap. Picked, it fills with blue; nothing is outlined on or off. `small` is for a long list, so all of it fits without scrolling. */
function OptionChip({ label, on, small, icon, onPress }: { label: string; on: boolean; small?: boolean; icon?: IconName; onPress: () => void }) {
  return (
    <Press accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={{ height: small ? 38 : 44, paddingHorizontal: small ? 14 : 17, borderRadius: radius.pill, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.blue : color.grey1 }}>
      {icon ? <Icon name={icon} size={19} color={on ? color.white : color.ink} /> : null}
      <Text style={{ fontSize: small ? 15 : 16, fontWeight: '600', color: on ? color.white : color.ink }}>{label}</Text>
    </Press>
  );
}

/** A big number over a track to drag, 18 to 65+, then Continue. */
function AgePicker({ onPick }: { onPick: (age: number) => void }) {
  const [age, setAge] = useState(23);
  const [width, setWidth] = useState(0);
  const last = useRef(age);
  const move = (e: GestureResponderEvent) => {
    if (!width) return;
    const share = Math.min(1, Math.max(0, e.nativeEvent.locationX / width));
    const next = Math.round(AGE_MIN + share * (AGE_MAX - AGE_MIN));
    if (next === last.current) return;
    last.current = next;
    setAge(next);
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const share = (age - AGE_MIN) / (AGE_MAX - AGE_MIN);
  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: 52, lineHeight: 56, fontWeight: '800', letterSpacing: -2, color: color.ink, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
        {age >= AGE_MAX ? '65+' : age}
      </Text>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel="Your age"
        accessibilityValue={{ min: AGE_MIN, max: AGE_MAX, now: age }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={move}
        onResponderMove={move}
        style={{ height: 40, justifyContent: 'center' }}
      >
        <View pointerEvents="none" style={{ height: 8, borderRadius: radius.pill, backgroundColor: color.grey2 }}>
          <View style={{ width: `${share * 100}%`, height: 8, borderRadius: radius.pill, backgroundColor: color.blue }} />
        </View>
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: Math.max(0, share * width - 14), width: 28, height: 28, borderRadius: radius.pill, backgroundColor: color.card, borderWidth: 2, borderColor: color.blue }}
        />
      </View>
      <View style={{ flexDirection: 'row' }}>
        <Button label="Continue" onPress={() => onPick(age)} />
      </View>
    </View>
  );
}

/** Text that writes itself. The unwritten part is there but clear, so nothing moves as it fills in. */
function Written({ text, shown, style }: { text: string; shown: number; style: object }) {
  return (
    <Text accessibilityLabel={text} style={style}>
      {text.slice(0, shown)}
      <Text style={{ color: 'transparent' }}>{text.slice(shown)}</Text>
    </Text>
  );
}

const INTRO_TOTAL = INTRO_LINES.reduce((n, l) => n + l.length, 0);
/** Where each line of the hello starts, counted in letters. */
const INTRO_STARTS = INTRO_LINES.map((_, i) => INTRO_LINES.slice(0, i).reduce((n, l) => n + l.length, 0));
const INTRO_STYLES = [
  { fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8, color: color.ink, textAlign: 'center' },
  { fontSize: 19, lineHeight: 27, fontWeight: '500', color: color.grey4, textAlign: 'center', marginTop: 10 },
  { fontSize: 24, lineHeight: 30, fontWeight: '800', letterSpacing: -0.4, color: color.ink, textAlign: 'center', marginTop: 16 },
] as const;

/**
 * The opening: an empty page, the mark fades in, then Noni writes its hello,
 * what is coming and its question in the middle of the screen, a breath
 * between each. The field shows up once the question is out. With the name
 * sent the whole thing fades (`out`) and the chat takes its place.
 */
function Intro({ onDone, out }: { onDone: () => void; out: boolean }) {
  const [n, setN] = useState(-1);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    // The mark gets a beat alone, each line writes, and a breath sits between lines.
    const wait = n < 0 ? 800 : n >= INTRO_TOTAL ? 220 : n > 0 && INTRO_STARTS.includes(n) ? 420 : 20;
    const timer = setTimeout(() => {
      if (n >= INTRO_TOTAL) done.current();
      else setN(Math.max(0, n) + (n < 0 ? 0 : 1));
    }, wait);
    return () => clearTimeout(timer);
  }, [n]);

  const fade = useSharedValue(1);
  useEffect(() => {
    if (out) fade.set(withTiming(0, { duration: INTRO_OUT_MS }));
  }, [out, fade]);
  const fading = useAnimatedStyle(() => ({ opacity: fade.get() }));

  const at = Math.max(0, n);
  return (
    <Animated.View style={[{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28, paddingBottom: 24 }, fading]}>
      <Animated.View entering={FadeIn.delay(150).duration(500)} style={{ marginBottom: 18 }}>
        <BubbleMark size={52} />
      </Animated.View>
      {INTRO_LINES.map((line, i) => (
        <Written key={i} text={line} shown={Math.min(line.length, Math.max(0, at - INTRO_STARTS[i]))} style={INTRO_STYLES[i]} />
      ))}
    </Animated.View>
  );
}

/** How long the hello takes to fade before the chat comes in. */
const INTRO_OUT_MS = 200;

export default function GetStartedScreen() {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const { session, loading: authLoading, refreshProfile, signOut } = useAuth();
  const userId = session?.user?.id ?? null;

  // The auth layout only mounts this once the session is known. Someone who just signed in with nothing
  // started gets the hello at once, the same as someone signed out: their account is looked up behind it.
  const [phase, setPhase] = useState<Phase>(userId && (guestId() || getStartedName()) ? 'loading' : 'name');
  /** The look up behind the hello is back. The name field waits for it, so a name is never sent into a chat that is about to be replaced. */
  const [checked, setChecked] = useState(!userId);
  const [lines, setLines] = useState<ChatLine[]>([{ role: 'assistant', text: ASK_NAME, slot: 'intro_name' }]);
  const [typing, setTyping] = useState<Typing | null>(null);
  const [pending, setPending] = useState<ChatSlot | null>(null);
  const [progress, setProgress] = useState<ChatProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const scroll = useRef<ScrollViewInstance>(null);
  // The name field waits for Noni to finish its question, then takes the keyboard.
  const [introDone, setIntroDone] = useState(false);
  const field = useRef<TextInputInstance>(null);
  const endIntro = useCallback(() => {
    setIntroDone(true);
    void Haptics.selectionAsync().catch(() => undefined);
  }, []);
  /** The name is sent: the hello fades before the chat comes in. */
  const [introOut, setIntroOut] = useState(false);
  const nameReady = phase === 'name' && introDone && !introOut && checked && !error;
  useEffect(() => {
    if (!nameReady) return;
    const timer = setTimeout(() => field.current?.focus(), 120);
    return () => clearTimeout(timer);
  }, [nameReady]);

  /** Noni's next line, streamed. The answer (none on the opening turn) is saved first. The line is written out by TypedLine; the answer controls wait for it. */
  const turn = useCallback(async (answer: ChatAnswer | null) => {
    setBusy(true);
    setError(null);
    setTyping({ text: '', streaming: true, slot: '' });
    let said = '';
    try {
      const result = await applyTurn(answer, (delta) => {
        said += delta;
        setTyping({ text: said.replace(/\s*[—–]\s*/g, ', '), streaming: true, slot: '' });
      });
      setTyping({ text: said.replace(/\s*[—–]\s*/g, ', ').trim(), streaming: false, slot: result.pending?.key ?? 'end' });
      setPending(result.pending);
      setProgress(result.progress);
      setPicked([]);
      setDraft('');
      // A guest has one step left: sign in, which saves it all. Anyone signed in is done: the app opens, with no closing line.
      if (result.pending?.kind === 'done') {
        if (guestId()) setPhase('google');
        else {
          setTyping(null);
          setPhase('done');
        }
      }
      if (result.pending?.kind === 'closed') setPhase('closed');
    } catch (e) {
      setTyping(null);
      setError(e instanceof Error ? e.message : 'Noni could not answer. Try again.');
    } finally {
      setBusy(false);
    }
  }, []);

  /** The line is fully written: it joins the conversation and the answer controls come in. */
  const written = useCallback(() => {
    setTyping((t) => {
      if (t) setLines((l) => [...l, { role: 'assistant', text: t.text, slot: t.slot }]);
      return null;
    });
    void Haptics.selectionAsync().catch(() => undefined);
  }, []);

  /** Reads the conversation as the server has it and carries on from there. */
  const sync = useCallback(async () => {
    setError(null);
    try {
      const state = await applyState();
      if (state.status === null) {
        const name = getStartedName();
        if (name) {
          await applyStart(name);
          setGetStartedName(null);
          setLines([
            { role: 'assistant', text: ASK_NAME, slot: 'intro_name' },
            { role: 'user', text: name, slot: 'intro_name' },
          ]);
          setPhase('chat');
          await turn(null);
          return;
        }
        setPhase('name');
        return;
      }
      if (state.status === 'rejected') {
        router.replace('/(auth)/invite-required');
        return;
      }
      setGetStartedName(null);
      setLines(state.messages);
      setProgress(state.progress);
      if (state.status !== 'draft' || state.pending?.kind === 'done') {
        setPending({ key: 'done', kind: 'done' });
        setPhase(guestId() ? 'google' : 'done');
        return;
      }
      setPending(state.pending);
      if (state.pending?.kind === 'closed' && state.messages.some((m) => m.slot === state.pending?.key)) {
        setPhase('closed');
        return;
      }
      setPhase('chat');
      const lastLine = state.messages[state.messages.length - 1];
      if (!lastLine || lastLine.role === 'user') await turn(null);
    } catch (e) {
      setTyping(null);
      setPhase((p) => (p === 'loading' ? 'chat' : p));
      setError(e instanceof Error ? e.message : 'The conversation could not be loaded.');
    }
  }, [turn]);

  /** Signed in: a guest's answers move to the account. A finished chat is an account now, and it opens; anything else carries on. */
  const resume = useCallback(async (noAccount = false) => {
    setError(null);
    try {
      // Only a guest's claim can have made an account since the caller looked.
      const guest = guestId() !== null;
      if (guest) await applyClaim();
      if ((guest || !noAccount) && (await hasNoniAccount())) {
        setGetStartedName(null);
        // The account exists now: load it, and the auth layout opens Campaigns.
        await refreshProfile();
        return;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Your answers could not be saved. Try again.');
      return;
    }
    await sync();
  }, [sync, refreshProfile]);

  // Signed out: Noni asks the name and the chat runs as a guest. Signed in
  // (at the end of the chat, or coming back): an existing account goes to its
  // own app, anyone else has their answers saved and carries on.
  useEffect(() => {
    if (authLoading || !userId) return;
    let alive = true;
    void (async () => {
      // Nothing started yet: the hello is already writing, and this runs behind it.
      if (guestId() || getStartedName()) setPhase('loading');
      const known = await hasNoniAccount().then(
        (has) => has,
        () => null,
      );
      if (known) {
        setGetStartedName(null);
        clearGuest();
        if (alive) await routeAfterSignIn();
        return;
      }
      if (alive) await resume(known === false);
      if (alive) setChecked(true);
    })();
    return () => {
      alive = false;
    };
  }, [authLoading, userId, resume]);

  const answer = (value: string | string[], text: string) => {
    if (!pending || busy) return;
    setLines((l) => [...l, { role: 'user', text, slot: pending.key }]);
    setPending(null);
    void turn({ slot: pending.key, value, text });
  };

  const sendTyped = () => {
    if (isPhone) {
      // The draft is the digits; the chat shows them written out.
      if (draft.length === 10 && !busy) answer(draft, phoneText(draft));
      return;
    }
    const text = isHandle && draft.trim() ? `@${draft.trim()}` : draft.trim();
    if (!text || busy) return;
    if (phase === 'name') {
      if (introOut) return;
      // First and last name: a nickname alone leaves nothing to sign an agreement with.
      if (!isFullName(text)) {
        toast.show('Type your first and last name');
        return;
      }
      setDraft('');
      setGetStartedName(text.slice(0, 60));
      // Nobody is signed in yet: the chat runs as a guest, and Google comes last.
      if (!userId) newGuest();
      setIntroOut(true);
      setTimeout(() => {
        setLines((l) => [...l, { role: 'user', text, slot: 'intro_name' }]);
        setTyping({ text: '', streaming: true, slot: '' });
        setPhase('chat');
        void sync();
      }, INTRO_OUT_MS);
      return;
    }
    answer(text, text);
  };

  const sendPicked = () => {
    if (!pending || picked.length === 0) return;
    const labels = pending.key === 'languages' ? picked.map(languageLabel) : (pending.options ?? []).filter((o) => picked.includes(o.value)).map((o) => o.label);
    answer(picked, labels.join(', '));
  };

  const toggle = (value: string) => {
    setPicked((p) => (p.includes(value) ? p.filter((v) => v !== value) : pending?.max && p.length >= pending.max ? p : [...p, value]));
  };

  async function continueWithGoogle() {
    setBusy(true);
    try {
      // The session change above takes it from here.
      await signInWithGoogle();
    } catch (e) {
      dialog.alert('Sign in failed', e instanceof Error ? e.message : 'Could not sign in with Google');
    } finally {
      setBusy(false);
    }
  }

  /** The account exists now: load it, and the auth layout opens Campaigns. */
  async function open() {
    setBusy(true);
    setError(null);
    try {
      if (!(await hasNoniAccount())) throw new Error('Your profile was not saved. Try again.');
      await refreshProfile();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open Noni. Try again.');
      setBusy(false);
    }
  }

  // The last answer is in and the account is made: straight into the app, where Congrats is waiting.
  useEffect(() => {
    if (phase === 'done') void open();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the chat ends
  }, [phase]);

  /** Back: someone signed in with no account yet is signed out, so the first screen is a clean start again. Their answers are kept. */
  async function leave() {
    if (userId && phase !== 'done') await signOut().catch(() => undefined);
    router.replace('/(auth)/login');
  }

  // The newest line is always in sight. Anything that makes the chat shorter (the keyboard coming up, the
  // answer controls opening) or longer (a new line) ends with the chat at its very bottom.
  const toEnd = useCallback((animated: boolean) => {
    scroll.current?.scrollToEnd({ animated });
    // Once more after the layout has settled: the first call can land before the new size is in.
    setTimeout(() => scroll.current?.scrollToEnd({ animated }), 80);
  }, []);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardWillShow', () => toEnd(true)), Keyboard.addListener('keyboardDidShow', () => toEnd(true)), Keyboard.addListener('keyboardDidHide', () => toEnd(true))];
    return () => subs.forEach((sub) => sub.remove());
  }, [toEnd]);
  // An Instagram or TikTok handle: the @ is already in the field, so it is never typed twice.
  const isHandle = phase === 'chat' && (pending?.key === 'instagram' || pending?.key === 'tiktok');
  // A phone number: the number pad, ten digits and nothing else, written as (555) 123-4567.
  const isPhone = phase === 'chat' && pending?.key === 'phone';
  const canSend = isPhone ? draft.length === 10 : draft.trim().length > 0;

  // The chips never take more than the room that leaves Noni's question in sight above them.
  const optionsMax = Math.max(150, Math.round(winH * 0.3));
  // Nothing to answer with shows until Noni's line is fully written.
  const ready = !busy && typing === null;
  const typed = phase === 'name' || (phase === 'chat' && ready && pending !== null && (pending.kind === 'text' || (pending.kind === 'choice' && !!pending.placeholder)));
  // Languages are found by search, every one of them, not picked from a wall of chips.
  const searching = phase === 'chat' && ready && pending?.key === 'languages';
  const options = phase === 'chat' && ready && pending && !searching && (pending.kind === 'choice' || pending.kind === 'multi') ? (pending.options ?? []) : [];
  const share = phase === 'done' ? 1 : progress && progress.total > 0 ? progress.at / progress.total : 0;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: color.card }}>
      <View style={{ paddingTop: insets.top }}>
        <View style={{ height: 52, flexDirection: 'row', alignItems: 'center', paddingLeft: 4, paddingRight: 48 }}>
          <Press accessibilityRole="button" accessibilityLabel="Back" onPress={() => void leave()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="chevron_left" size={32} color={color.ink} />
          </Press>
          <View style={{ flex: 1, alignItems: 'center' }}>{phase === 'name' ? null : <Wordmark size={20} />}</View>
        </View>
        <View style={{ height: 4, marginHorizontal: 20, borderRadius: radius.pill, backgroundColor: color.grey1, opacity: phase === 'name' ? 0 : 1 }}>
          <View style={{ width: `${Math.round(share * 100)}%`, height: 4, borderRadius: radius.pill, backgroundColor: color.blue }} />
        </View>
      </View>

      {phase === 'name' ? (
        <Intro onDone={endIntro} out={introOut} />
      ) : (
      <Animated.View entering={FadeIn.duration(320)} style={{ flex: 1 }}>
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        // The newest line stays in sight: when words are added, and when the answer controls open under the chat and it gets shorter.
        onContentSizeChange={() => toEnd(true)}
        onLayout={() => toEnd(false)}
        contentContainerStyle={{ gap: 18, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 20 }}
      >
        {lines.map((line, i) => (line.role === 'assistant' ? <NoniLine key={i} text={line.text} /> : <MyLine key={i} text={line.text} />))}
        {typing !== null ? <TypedLine text={typing.text} streaming={typing.streaming} onDone={written} /> : null}
      </ScrollView>
      </Animated.View>
      )}

      <View style={{ paddingBottom: Math.max(insets.bottom, 16) - 8 }}>
      <Reveal>
      <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8, gap: 12 }}>
        {error ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ flex: 1, fontSize: 14, lineHeight: 19, color: color.pink }}>{error}</Text>
            <Button label="Retry" pill variant="quiet" disabled={busy} onPress={() => (phase === 'done' ? void open() : userId ? void resume().then(() => setChecked(true)) : void sync())} />
          </View>
        ) : null}

        {(phase === 'loading' && userId) || phase === 'done' ? error ? null : <ActivityIndicator color={color.grey3} style={{ height: 52 }} /> : null}

        {phase === 'google' && typing === null ? (
          <Animated.View entering={FadeIn.duration(260)}>
          <Press
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            disabled={busy}
            onPress={() => void continueWithGoogle()}
            style={{ height: 52, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: color.card, borderWidth: 1.5, borderColor: color.grey2, opacity: busy ? 0.55 : 1 }}
          >
            {busy ? (
              <ActivityIndicator color={color.ink} />
            ) : (
              <>
                <GoogleMark size={19} />
                <Text style={{ fontSize: 17, fontWeight: '700', color: color.ink }}>Continue with Google</Text>
              </>
            )}
          </Press>
          </Animated.View>
        ) : null}

        {phase === 'chat' && ready && pending?.kind === 'age' ? <Animated.View entering={FadeIn.duration(260)}><AgePicker onPick={(age) => answer(String(age), age >= AGE_MAX ? '65+' : String(age))} /></Animated.View> : null}

        {searching ? (
          <Animated.View entering={FadeIn.duration(260)}>
            <LanguagePicker value={picked} onToggle={toggle} max={pending?.max ?? MAX_LANGUAGES} />
          </Animated.View>
        ) : null}

        {options.length > 0 ? (
          <Animated.View entering={FadeIn.duration(260)}>
          <ScrollView style={{ maxHeight: optionsMax, flexGrow: 0 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {options.map((o) => (
              <OptionChip key={o.value} label={o.label} small={options.length > 6} on={picked.includes(o.value)} onPress={() => (pending?.kind === 'multi' ? toggle(o.value) : answer(o.value, o.label))} />
            ))}
          </ScrollView>
          </Animated.View>
        ) : null}

        {phase === 'chat' && ready && pending?.kind === 'multi' ? (
          <View style={{ flexDirection: 'row' }}>
            <Button label="Continue" disabled={picked.length === 0} onPress={sendPicked} />
          </View>
        ) : null}

        {typed && (phase !== 'name' || nameReady) ? (
          <Animated.View entering={FadeIn.duration(320)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingLeft: 18, paddingRight: 6, borderRadius: 26, borderWidth: 1.5, borderColor: color.grey2, backgroundColor: color.card }}>
            {isHandle ? <Text style={{ fontSize: 17, fontWeight: '600', color: color.ink, marginRight: -6 }}>@</Text> : null}
            <TextInput
              ref={field}
              // Keyed, so the keyboard swaps to the number pad for this one question.
              key={isPhone ? 'phone' : 'text'}
              autoFocus={isPhone}
              value={isPhone ? phoneText(draft) : draft}
              onChangeText={(t) => setDraft(isPhone ? phoneDigits(t) : isHandle ? t.replace(/^[@\s]+/, '') : t)}
              keyboardType={isPhone ? 'number-pad' : 'default'}
              textContentType={isPhone ? 'telephoneNumber' : 'none'}
              autoComplete={isPhone ? 'tel' : 'off'}
              onFocus={() => toEnd(true)}
              autoCapitalize={phase === 'name' ? 'words' : 'none'}
              autoCorrect={false}
              returnKeyType="send"
              onSubmitEditing={sendTyped}
              placeholder={phase === 'name' ? 'First and last name' : isPhone ? '(555) 555-5555' : isHandle ? 'yourhandle' : (pending?.placeholder ?? 'Type your answer')}
              placeholderTextColor={color.grey3}
              style={{ flex: 1, fontSize: 17, color: color.ink, paddingVertical: 12 }}
            />
            <Press
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={!canSend}
              onPress={sendTyped}
              style={{ width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: canSend ? color.blue : color.grey2 }}
            >
              <Icon name="arrow_upward" size={22} weight={700} color={color.white} />
            </Press>
          </Animated.View>
        ) : null}

      </View>
      </Reveal>
      </View>
    </KeyboardAvoidingView>
  );
}
