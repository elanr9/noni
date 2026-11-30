// A creator's legal details, asked once: legal name, date of birth, country,
// home address, a confirmation, then the ID check on Stripe's page. One thing
// per page. Coming back later opens on the review page, where any line can be
// changed. Data comes in as props; the route loads and saves.
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Linking, Platform, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ALL_COUNTRIES, countryName } from '../../../../lib/countries';
import { TERMS_URL, addressLine, birthInputFromIso, formatBirthInput, legalStepError, parseBirthInput, type IdentityOutcome, type IdentityStatus, type LegalDetails, type LegalStep } from '../../../../lib/legal';
import { color, radius, text } from '../../../../theme/v2';
import { Button, Field, Icon, Press, type IconName } from '../../../v2';

type Step = LegalStep | 'confirm' | 'identity' | 'done';
const ASK: LegalStep[] = ['name', 'birth', 'country', 'address'];

const TITLE: Record<Step, string> = {
  name: 'Legal name',
  birth: 'Date of birth',
  country: 'Country',
  address: 'Home address',
  confirm: 'Confirm',
  identity: 'Verify your ID',
  done: 'All set',
};

export interface LegalSetupScreenProps {
  initial: LegalDetails;
  /** Details are already on file: open on the review page. */
  completed: boolean;
  identityStatus: IdentityStatus;
  /** The ID check is part of the setup (Stripe Identity is on). */
  identityRequired: boolean;
  onSave: (details: LegalDetails) => Promise<void>;
  onVerify: () => Promise<IdentityOutcome>;
  /** Can the ID check run at all. Asked once after the first save when it is not yet required. */
  onProbe: () => Promise<boolean>;
  onDone: () => void;
  onBack: () => void;
}

export function LegalSetupScreen({ initial, completed, identityStatus, identityRequired, onSave, onVerify, onProbe, onDone, onBack }: LegalSetupScreenProps) {
  const insets = useSafeAreaInsets();
  const needsId = identityRequired && identityStatus !== 'verified';
  const [step, setStep] = useState<Step>(completed ? (needsId ? 'identity' : 'confirm') : 'name');
  // Changing one line from the review page comes straight back to it.
  const [editing, setEditing] = useState(false);
  const [d, setD] = useState<LegalDetails>(initial);
  const [birth, setBirth] = useState(birthInputFromIso(initial.dateOfBirth));
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idState, setIdState] = useState<IdentityStatus>(identityStatus);

  const set = (patch: Partial<LegalDetails>) => {
    setError(null);
    setD((cur) => ({ ...cur, ...patch }));
  };

  const countries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? ALL_COUNTRIES.filter((c) => c.name.toLowerCase().includes(q)) : ALL_COUNTRIES;
    // The United States first while nothing is typed.
    return q ? list : [...list.filter((c) => c.code === 'US'), ...list.filter((c) => c.code !== 'US')];
  }, [search]);

  const at = step === 'confirm' || step === 'identity' || step === 'done' ? ASK.length : ASK.indexOf(step);
  const share = step === 'done' ? 1 : (at + (step === 'identity' ? 1 : 0)) / (ASK.length + 2);

  const back = () => {
    setError(null);
    if (editing) {
      setEditing(false);
      setStep('confirm');
    } else if (step === 'name' || step === 'done' || (completed && (step === 'confirm' || step === 'identity'))) onBack();
    else if (step === 'confirm') setStep('address');
    else if (step === 'identity') setStep('confirm');
    else setStep(ASK[ASK.indexOf(step as LegalStep) - 1]);
  };

  const next = () => {
    if (step === 'done') return onDone();
    if (step === 'confirm') return void confirm();
    if (step === 'identity') return void verify();
    const problem = legalStepError(step, d);
    if (problem) {
      setError(problem);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      return;
    }
    void Haptics.selectionAsync().catch(() => undefined);
    if (editing) {
      setEditing(false);
      setStep('confirm');
    } else setStep(ASK[ASK.indexOf(step) + 1] ?? 'confirm');
  };

  const finish = () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setStep('done');
  };

  const confirm = async () => {
    for (const s of ASK) {
      const problem = legalStepError(s, d);
      if (problem) {
        setError(problem);
        setStep(s);
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(d);
      if (idState === 'verified') finish();
      else if (identityRequired || (await onProbe().catch(() => false))) setStep('identity');
      else finish();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your details. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await onVerify();
      if (res.status === 'unavailable' || res.status === 'verified') {
        if (res.status === 'verified') setIdState('verified');
        finish();
      } else if (res.status === 'pending') {
        setIdState('pending');
        setError('Still checking. Try again in a minute.');
      } else if (res.status === 'failed') {
        setIdState('failed');
        setError(res.message ?? 'The check did not pass. Try again.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The ID check is not available right now. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const edit = (s: LegalStep) => {
    setError(null);
    setEditing(true);
    setStep(s);
  };

  const label =
    step === 'done' ? 'Done' : step === 'confirm' ? (busy ? 'Saving' : 'Confirm') : step === 'identity' ? (busy ? 'Checking' : idState === 'failed' || idState === 'pending' ? 'Try again' : 'Start') : editing ? 'Save' : 'Continue';

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: color.card }}>
      <View style={{ paddingTop: insets.top }}>
        <View style={{ height: 52, justifyContent: 'center', paddingLeft: 4 }}>
          {step !== 'done' ? (
            <Press accessibilityRole="button" accessibilityLabel="Back" onPress={back} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="chevron_left" size={32} color={color.ink} />
            </Press>
          ) : null}
        </View>
        {step !== 'done' ? (
          <View style={{ height: 4, marginHorizontal: 20, borderRadius: radius.pill, backgroundColor: color.grey1 }}>
            <View style={{ width: `${Math.round(share * 100)}%`, height: 4, borderRadius: radius.pill, backgroundColor: color.blue }} />
          </View>
        ) : null}
      </View>

      <Animated.View key={step} entering={FadeIn.duration(180)} style={{ flex: 1, paddingHorizontal: 20, paddingTop: 24 }}>
        {step === 'done' ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 24 }}>
            <View style={{ width: 132, height: 132, borderRadius: 40, backgroundColor: color.greenTint, alignItems: 'center', justifyContent: 'center', marginBottom: 28 }}>
              <Icon name={idState === 'verified' ? 'verified' : 'check'} size={64} weight={700} color={color.green} />
            </View>
            <Text style={{ fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.7, color: color.ink, textAlign: 'center' }}>{idState === 'verified' ? "You're verified" : TITLE.done}</Text>
            <View style={{ alignSelf: 'stretch', marginTop: 28, paddingHorizontal: 16, borderRadius: radius.card, backgroundColor: color.grey1 }}>
              {[`${d.firstName.trim()} ${d.lastName.trim()}`.trim(), addressLine(d), idState === 'verified' ? 'Photo ID and selfie' : ''].filter(Boolean).map((line, i) => (
                <Animated.View key={line} entering={FadeIn.duration(260).delay(160 + i * 140)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderTopWidth: i ? 1 : 0, borderTopColor: color.grey2 }}>
                  <Icon name="check_circle" size={22} color={color.green} />
                  <Text numberOfLines={1} style={[text.row, { flex: 1 }]}>{line}</Text>
                </Animated.View>
              ))}
            </View>
          </View>
        ) : (
          <>
            <Text style={[text.title, { fontSize: 28, lineHeight: 34, marginBottom: 20 }]}>{step === 'identity' && busy ? 'Checking your ID' : TITLE[step]}</Text>

            {step === 'name' ? (
              <>
                <Field value={d.firstName} onChange={(v) => set({ firstName: v })} placeholder="First name" autoFocus autoCapitalize="words" autoCorrect={false} textContentType="givenName" returnKeyType="next" />
                <Field value={d.lastName} onChange={(v) => set({ lastName: v })} placeholder="Last name" autoCapitalize="words" autoCorrect={false} textContentType="familyName" returnKeyType="done" onSubmitEditing={next} />
              </>
            ) : null}

            {step === 'birth' ? (
              <Field
                value={birth}
                onChange={(v) => {
                  const shown = formatBirthInput(v);
                  setBirth(shown);
                  set({ dateOfBirth: parseBirthInput(shown) ?? '' });
                }}
                placeholder="MM/DD/YYYY"
                autoFocus
                keyboardType="number-pad"
                maxLength={10}
              />
            ) : null}

            {step === 'country' ? (
              <>
                <Field value={search} onChange={setSearch} placeholder="Search" autoCorrect={false} right={<Icon name="search" size={20} color={color.grey3} />} />
                <FlatList
                  data={countries}
                  keyExtractor={(c) => c.code}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  style={{ flex: 1 }}
                  renderItem={({ item }) => {
                    const on = item.code === d.country;
                    return (
                      <Press
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        onPress={() => set({ country: item.code, region: item.code === d.country ? d.region : '', postalCode: item.code === d.country ? d.postalCode : '' })}
                        style={{ flexDirection: 'row', alignItems: 'center', height: 52, paddingHorizontal: 14, borderRadius: radius.option, backgroundColor: on ? color.blueTint : color.card }}
                      >
                        <Text numberOfLines={1} style={[text.row, { flex: 1, color: on ? color.blueDeep : color.ink }]}>{item.name}</Text>
                        {on ? <Icon name="check" size={22} weight={700} color={color.blueDeep} /> : null}
                      </Press>
                    );
                  }}
                />
              </>
            ) : null}

            {step === 'address' ? (
              <>
                <Field value={d.line1} onChange={(v) => set({ line1: v })} placeholder="Street address" autoFocus autoCapitalize="words" textContentType="streetAddressLine1" />
                <Field value={d.line2} onChange={(v) => set({ line2: v })} placeholder="Apt or unit" autoCapitalize="words" textContentType="streetAddressLine2" />
                <Field value={d.city} onChange={(v) => set({ city: v })} placeholder="City" autoCapitalize="words" textContentType="addressCity" />
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Field
                    style={{ flex: 1 }}
                    value={d.region}
                    onChange={(v) => set({ region: d.country === 'US' ? v.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 2) : v })}
                    placeholder={d.country === 'US' ? 'State' : 'Region'}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    textContentType="addressState"
                  />
                  <Field
                    style={{ flex: 1 }}
                    value={d.postalCode}
                    onChange={(v) => set({ postalCode: v })}
                    placeholder={d.country === 'US' ? 'ZIP' : 'Postal code'}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    keyboardType={d.country === 'US' ? 'number-pad' : 'default'}
                    textContentType="postalCode"
                  />
                </View>
              </>
            ) : null}

            {step === 'confirm' ? (
              <>
                <Line icon="person" value={`${d.firstName.trim()} ${d.lastName.trim()}`} onPress={() => edit('name')} />
                <Line icon="calendar_today" value={birthInputFromIso(d.dateOfBirth)} onPress={() => edit('birth')} />
                <Line icon="public" value={countryName(d.country)} onPress={() => edit('country')} />
                <Line icon="home" value={addressLine(d)} onPress={() => edit('address')} />
                {idState === 'verified' ? <Line icon="verified" value="ID verified" tone="green" /> : null}
                <Text style={[text.meta, { marginTop: 16 }]}>
                  I confirm this is correct, that I work as an independent contractor, not an employee, and I agree to the{' '}
                  <Text accessibilityRole="link" onPress={() => void Linking.openURL(TERMS_URL)} style={{ textDecorationLine: 'underline' }}>
                    Noni Terms
                  </Text>
                  .
                </Text>
              </>
            ) : null}

            {step === 'identity' && busy ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 48 }}>
                <View style={{ width: 132, height: 132, borderRadius: 40, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
                  <ActivityIndicator size="large" color={color.blue} />
                </View>
              </View>
            ) : step === 'identity' ? (
              <>
                <Line icon="badge" value="Photo ID" />
                <Line icon="photo_camera" value="Selfie" />
                {d.country === 'US' ? <Line icon="lock" value="Social Security number" /> : null}
              </>
            ) : null}

            {error ? <Text style={{ fontSize: 14, lineHeight: 19, color: color.pink, marginTop: 4 }}>{error}</Text> : null}
          </>
        )}
      </Animated.View>

      <View style={{ flexDirection: 'row', paddingHorizontal: 20, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 16) }}>
        <Button label={label} disabled={busy} onPress={next} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Line({ icon, value, onPress, tone }: { icon: IconName; value: string; onPress?: () => void; tone?: 'green' }) {
  const fg = tone === 'green' ? color.green : color.blueDeep;
  const body = (
    <>
      <View style={{ width: 34, height: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: tone === 'green' ? color.greenTint : color.blueTint }}>
        <Icon name={icon} size={19} color={fg} />
      </View>
      <Text numberOfLines={2} style={[text.row, { flex: 1 }]}>{value}</Text>
      {onPress ? <Icon name="edit" size={18} color={color.grey3} /> : null}
    </>
  );
  const style = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, minHeight: 56 };
  return onPress ? (
    <Press accessibilityRole="button" accessibilityLabel={`Change ${value}`} onPress={onPress} style={style}>
      {body}
    </Press>
  ) : (
    <View style={style}>{body}</View>
  );
}
