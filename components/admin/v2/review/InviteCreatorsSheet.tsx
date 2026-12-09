// Invite someone by name and email. One grouped card, one button, and a
// popped check when the invite is out.
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Share, Text, TextInput, View, type TextInputInstance } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { companyCreatorLink, inviteCreator } from '../../../../lib/admin-api';
import { color, motion, radius, text } from '../../../../theme/v2';
import { Button, Icon, Press, Sheet, type IconName } from '../../../v2';
import { toast } from '../../../v2/Toast';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** How long the sent check stays up before the sheet closes itself. */
const SENT_MS = 1300;

export interface InvitePersonSheetProps {
  open: boolean;
  onClose: () => void;
  /** 2 to 4 plain words. */
  title: string;
  send: (name: string, email: string) => Promise<void>;
  /** After a successful invite. */
  onSent?: (email: string) => void;
  /** Under the fields, e.g. the group link row. */
  aside?: React.ReactNode;
}

export function InvitePersonSheet({ open, onClose, title, send, onSent, aside }: InvitePersonSheetProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const emailRef = useRef<TextInputInstance>(null);
  // Each opening starts empty.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName('');
      setEmail('');
      setSentTo(null);
    }
  }

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!sentTo) return;
    const timer = setTimeout(() => closeRef.current(), SENT_MS);
    return () => clearTimeout(timer);
  }, [sentTo]);

  const nameOk = name.trim().length > 0;
  const emailOk = EMAIL_RE.test(email.trim());
  const valid = nameOk && emailOk;

  const submit = async () => {
    if (!valid || sending) return;
    const to = email.trim().toLowerCase();
    setSending(true);
    try {
      await send(name.trim(), to);
      Keyboard.dismiss();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setSentTo(to);
      onSent?.(to);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send. Try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={sentTo ? undefined : title}
      footer={
        sentTo ? undefined : (
          <Button label={sending ? 'Sending' : 'Send invite'} icon={sending ? undefined : 'send'} disabled={!valid || sending} onPress={() => void submit()} />
        )
      }
    >
      {sentTo ? (
        <Animated.View entering={FadeIn.duration(160)} style={{ alignItems: 'center', paddingTop: 12, paddingBottom: 20 }}>
          <Animated.View
            entering={ZoomIn.springify().damping(11).stiffness(220)}
            style={{ width: 72, height: 72, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name="check" size={40} weight={700} color={color.white} />
          </Animated.View>
          <Text style={[text.card, { fontSize: 24, lineHeight: 30, marginTop: 16 }]}>Invite sent</Text>
          <Text numberOfLines={1} style={[text.body, { color: color.grey4, marginTop: 4 }]}>{sentTo}</Text>
        </Animated.View>
      ) : (
        <View style={{ gap: 12 }}>
        <View style={{ backgroundColor: color.grey1, borderRadius: radius.card }}>
          <InputRow
            icon="person"
            ok={nameOk}
            value={name}
            onChange={setName}
            placeholder="Name"
            autoCapitalize="words"
            textContentType="name"
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
          />
          <View style={{ height: 1, marginLeft: 52, backgroundColor: color.grey2 }} />
          <InputRow
            inputRef={emailRef}
            icon="mail"
            ok={emailOk}
            value={email}
            onChange={setEmail}
            placeholder="Email"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={() => void submit()}
            right={sending ? <ActivityIndicator size="small" color={color.blue} /> : undefined}
          />
        </View>
        {aside}
        </View>
      )}
    </Sheet>
  );
}

type InputRowProps = Omit<React.ComponentProps<typeof TextInput>, 'style' | 'value' | 'onChange' | 'onChangeText'> & {
  icon: IconName;
  /** The field holds a usable value: a check pops in at the right. */
  ok: boolean;
  value: string;
  onChange: (value: string) => void;
  inputRef?: React.RefObject<TextInputInstance | null>;
  right?: React.ReactNode;
};

function InputRow({ icon, ok, value, onChange, inputRef, right, ...rest }: InputRowProps) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, paddingHorizontal: 16 }}>
      <Icon name={icon} size={24} color={color.grey3} />
      <TextInput
        {...rest}
        ref={inputRef}
        value={value}
        onChangeText={onChange}
        placeholderTextColor={color.grey3}
        accessibilityLabel={rest.placeholder}
        style={{ flex: 1, padding: 0, margin: 0, fontSize: 17, color: color.ink, height: 56 }}
      />
      {right ??
        (ok ? (
          <Animated.View entering={ZoomIn.springify().damping(12).stiffness(260)}>
            <Icon name="check" size={20} weight={700} color={color.blue} />
          </Animated.View>
        ) : null)}
    </View>
  );
}

export interface InviteCreatorsSheetProps {
  open: boolean;
  companyId: string | undefined;
  onClose: () => void;
  /** After a successful invite. */
  onSent?: (email: string) => void;
}

/** Invite a creator to the company by email, from Review, Creators, Messages or Settings, or share the company's group link. */
export function InviteCreatorsSheet({ open, companyId, onClose, onSent }: InviteCreatorsSheetProps) {
  const [linking, setLinking] = useState(false);
  const shareLink = async () => {
    if (!companyId || linking) return;
    setLinking(true);
    try {
      const url = await companyCreatorLink(companyId);
      Keyboard.dismiss();
      onClose();
      // iOS shows one sheet at a time: the share sheet opens once this one has closed.
      setTimeout(() => {
        void Share.share({ message: url }).catch(() => undefined);
      }, motion.sheet + 80);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not make the link. Try again.');
    } finally {
      setLinking(false);
    }
  };
  return (
    <InvitePersonSheet
      open={open}
      onClose={onClose}
      title="Invite a creator"
      onSent={onSent}
      aside={
        <Press
          accessibilityRole="button"
          accessibilityLabel="Share group link"
          onPress={() => void shareLink()}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, paddingHorizontal: 16, borderRadius: radius.card, backgroundColor: color.grey1 }}
        >
          <Icon name="link" size={24} color={color.blueDeep} />
          <Text style={{ flex: 1, fontSize: 17, fontWeight: '600', color: color.blueDeep }}>Share group link</Text>
          {linking ? <ActivityIndicator size="small" color={color.blue} /> : <Icon name="open_in_new" size={20} color={color.grey3} />}
        </Press>
      }
      send={async (name, email) => {
        if (!companyId) throw new Error('Could not send. Try again.');
        await inviteCreator(companyId, name, email);
      }}
    />
  );
}
