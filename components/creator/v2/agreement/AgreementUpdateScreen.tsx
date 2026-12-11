// A company changed its terms: the creator reads what moved, when it starts,
// and signs the new agreement. One screen, nothing to scroll: the company,
// each term old to new, the contract behind one card, the line to sign on.
// Until it starts they keep posting on the terms they signed before.
// Overdue: the time to sign ran out, so posting waits on this signature.
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { dayLabel, updateTitle, type AgreementUpdate, type TermLine } from '../../../../lib/agreement-updates';
import { isFullName } from '../../../../lib/marketplace';
import { color, radius, shadow, space, text } from '../../../../theme/v2';
import { BrandButton, brandAccent } from '../../../marketplace/creator/BrandButton';
import { LogoTile } from '../../../marketplace/creator/LogoTile';
import { ContractText } from '../../../marketplace/parts';
import { SignaturePad, isDrawn } from '../../../marketplace/SignaturePad';
import { Button, Icon, IconButton, Press, Screen, Sheet, dialog } from '../../../v2';

export interface AgreementUpdateScreenProps {
  update: AgreementUpdate;
  /** The legal name on file, offered as the signature. */
  defaultName: string;
  /** Signs it. Resolves with the day the new terms start paying (YYYY-MM-DD). */
  onSign: (signedName: string, signature: string) => Promise<{ pay_from: string | null }>;
  /** Leaves the company instead of signing. */
  onLeave: () => Promise<void>;
  onBack: () => void;
  onDone: () => void;
  /** Start on the signed page (dev preview). */
  initialDone?: string | null;
  /** Today as YYYY-MM-DD (dev preview); the phone's day by default. */
  today?: string;
}

function localDay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** One term: what it is, the old value struck through, the new one in the company's colour. */
function Line({ line, accent, tight, last }: { line: TermLine; accent: string; tight: boolean; last: boolean }) {
  return (
    <View
      accessibilityLabel={line.from ? `${line.label}, ${line.from} to ${line.to ?? ''}` : `${line.label}, ${line.to ?? ''}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: tight ? 38 : 48, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.grey1 }}
    >
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', color: color.ink }}>
        {line.label}
      </Text>
      {line.from ? (
        <>
          <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontWeight: '600', color: color.grey3, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] }}>{line.from}</Text>
          <Icon name="arrow_forward" size={16} color={color.grey3} />
        </>
      ) : null}
      <Text numberOfLines={1} style={{ fontSize: 18, lineHeight: 23, fontWeight: '800', letterSpacing: -0.3, color: accent, fontVariant: ['tabular-nums'] }}>{line.to}</Text>
    </View>
  );
}

export function AgreementUpdateScreen({ update: u, defaultName, onSign, onLeave, onBack, onDone, initialDone, today = localDay() }: AgreementUpdateScreenProps) {
  const [name, setName] = useState(defaultName);
  const [signature, setSignature] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contractOpen, setContractOpen] = useState(false);
  const [payFrom, setPayFrom] = useState<string | null | undefined>(initialDone);

  const accent = brandAccent(u.brand_color);
  const overdue = u.status === 'overdue';
  const title = updateTitle(u.lines);
  // Signed late, or sent to start at once: it starts the day it is signed.
  const live = overdue || u.starts_on <= today;
  // A short phone (iPhone SE) gets a smaller head and pad, and pages the terms, so nothing scrolls.
  const short = useWindowDimensions().height < 740;
  const perPage = short ? 3 : 7;
  const pages = Math.max(1, Math.ceil(u.lines.length / perPage));
  const [page, setPage] = useState(0);
  const shown = u.lines.slice(page * perPage, page * perPage + perPage);
  const tight = short || u.lines.length > 4;
  const padHeight = short ? 104 : 150;

  const sign = async () => {
    if (busy) return;
    // Sign is never a dead button: a tap with something missing says what.
    if (!isDrawn(signature)) return setError('Draw your signature in the box');
    if (!isFullName(name)) return setError('Type your first and last name');
    setBusy(true);
    setError(null);
    try {
      const r = await onSign(name.trim().replace(/\s+/g, ' '), signature);
      setPayFrom(r.pay_from ?? today);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not go through. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const leave = () =>
    dialog.alert(`Leave ${u.company_name}?`, undefined, [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => {
          void onLeave().catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not leave. Try again.'));
        },
      },
    ]);

  if (payFrom !== undefined) {
    const started = !payFrom || payFrom <= today;
    return (
      <Screen white footer={<BrandButton brand={u.brand_color} label="Done" onPress={onDone} />}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <View style={{ marginBottom: 20 }}>
            <LogoTile name={u.company_name} logoPath={u.logo_path} brandColor={u.brand_color} companyId={u.company_id} size={88} />
            <Animated.View entering={FadeIn.delay(160).duration(180)} style={{ position: 'absolute', right: -12, bottom: -12, width: 40, height: 40, borderRadius: radius.pill, backgroundColor: color.green, borderWidth: 4, borderColor: color.card, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="check" size={22} weight={700} color={color.white} />
            </Animated.View>
          </View>
          <Animated.Text entering={FadeInDown.delay(120).duration(260)} style={[text.title, { fontSize: 28, lineHeight: 34, textAlign: 'center' }]}>
            {started ? `${title} is live` : `${title} starts ${dayLabel(payFrom)}`}
          </Animated.Text>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      back={onBack}
      right={<IconButton name="logout" label={`Leave ${u.company_name}`} onPress={leave} />}
      footer={<BrandButton brand={u.brand_color} label={busy ? 'Signing' : 'Sign'} disabled={busy} onPress={sign} />}
    >
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        {/* It fits one screen; on a phone too short for it the page scrolls rather than cut the signature off. */}
        <ScrollView scrollEnabled={!drawing} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingBottom: 16 }}>
          <View style={{ flex: 1, minHeight: short ? 92 : tight ? 104 : 128, alignItems: 'center', justifyContent: 'center', paddingBottom: short ? 8 : 12 }}>
            <LogoTile name={u.company_name} logoPath={u.logo_path} brandColor={u.brand_color} companyId={u.company_id} size={short ? 40 : tight ? 48 : 60} />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ marginTop: short ? 6 : 10, fontSize: short ? 24 : 28, lineHeight: short ? 30 : 34, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' }}>
              {overdue ? 'Sign to keep posting' : title}
            </Text>
            {overdue ? null : (
              <Text style={{ marginTop: 2, fontSize: 16, lineHeight: 22, fontWeight: '700', color: accent, fontVariant: ['tabular-nums'] }}>
                {live ? 'Starts when you sign' : `Starts ${dayLabel(u.starts_on)}`}
              </Text>
            )}
          </View>

          {u.lines.length > 0 ? (
            <View style={{ paddingHorizontal: 16, paddingVertical: 4, marginBottom: space.cardGap, borderRadius: 20, backgroundColor: color.card, ...shadow.card }}>
              {shown.map((line, i) => (
                <Line key={line.key} line={line} accent={accent} tight={tight} last={i === shown.length - 1 && pages === 1} />
              ))}
              {pages > 1 ? (
                <View style={{ height: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                  <Text style={[text.meta, { fontWeight: '700', marginRight: 4, fontVariant: ['tabular-nums'] }]}>{page + 1} of {pages}</Text>
                  <Press accessibilityRole="button" accessibilityLabel="Earlier terms" disabled={page === 0} onPress={() => setPage(page - 1)} hitSlop={6} style={{ width: 32, height: 32, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center', opacity: page === 0 ? 0.4 : 1 }}>
                    <Icon name="chevron_left" size={22} color={color.ink} />
                  </Press>
                  <Press accessibilityRole="button" accessibilityLabel="More terms" disabled={page >= pages - 1} onPress={() => setPage(page + 1)} hitSlop={6} style={{ width: 32, height: 32, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center', opacity: page >= pages - 1 ? 0.4 : 1 }}>
                    <Icon name="chevron_right" size={22} color={color.ink} />
                  </Press>
                </View>
              ) : null}
            </View>
          ) : null}

          <Press accessibilityRole="button" accessibilityLabel="View contract" onPress={() => setContractOpen(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: tight ? 10 : 14, marginBottom: space.cardGap, borderRadius: 20, backgroundColor: color.card, ...shadow.card }}>
            <View style={{ width: tight ? 40 : 48, height: tight ? 40 : 48, borderRadius: 15, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="description" size={24} color={accent} />
            </View>
            <Text style={{ flex: 1, fontSize: 18, lineHeight: 23, fontWeight: '800', letterSpacing: -0.3, color: color.ink }}>View contract</Text>
            <Icon name="chevron_right" size={24} color={color.grey3} />
          </Press>

          {/* The signature block as it sits on paper: the line to sign on, the name printed under it. */}
          <View style={{ borderRadius: 20, backgroundColor: color.card, ...shadow.card }}>
            <View>
              <SignaturePad bare height={padHeight} value={signature} onChange={setSignature} onDrawing={setDrawing} />
              {signature ? null : (
                <Text pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: padHeight / 2 - 17, textAlign: 'center', fontSize: 20, fontWeight: '700', color: drawing ? 'transparent' : color.grey3 }}>
                  Sign here
                </Text>
              )}
              {signature ? (
                <Press accessibilityRole="button" accessibilityLabel="Clear signature" onPress={() => setSignature('')} hitSlop={8} style={{ position: 'absolute', top: 10, right: 10, height: 30, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: color.grey1, justifyContent: 'center' }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>Clear</Text>
                </Press>
              ) : null}
            </View>
            <View style={{ height: 1.5, marginHorizontal: 18, backgroundColor: color.grey2 }} />
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Your full legal name"
              placeholderTextColor={color.grey3}
              accessibilityLabel="Your full legal name"
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={80}
              style={{ height: short ? 46 : 52, paddingHorizontal: 18, margin: 0, fontSize: 17, fontWeight: '700', color: color.ink }}
            />
          </View>
          {error ? <Text style={[text.body, { color: color.pink, marginTop: 10 }]}>{error}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet open={contractOpen} onClose={() => setContractOpen(false)} title={u.contract_title} footer={<Button variant="quiet" label="Close" onPress={() => setContractOpen(false)} />}>
        <ContractText body={u.contract_body} />
      </Sheet>
    </Screen>
  );
}

/** Home while an agreement is overdue: posting is locked, so the one thing on the tab is the way to sign. */
export function AgreementLock({ update: u, onSign }: { update: AgreementUpdate; onSign: () => void }) {
  return (
    <Screen white tabRoot footer={<BrandButton brand={u.brand_color} label="Sign" onPress={onSign} />}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
        <LogoTile name={u.company_name} logoPath={u.logo_path} brandColor={u.brand_color} companyId={u.company_id} size={88} />
        <Text style={[text.title, { marginTop: 20, fontSize: 28, lineHeight: 34, textAlign: 'center' }]}>Sign to keep posting</Text>
      </View>
    </Screen>
  );
}

/** Home while a new agreement waits: one row above the posts, in the company's colour. */
export function AgreementUpdateCard({ update: u, onPress, today = localDay() }: { update: AgreementUpdate; onPress: () => void; today?: string }) {
  const accent = brandAccent(u.brand_color);
  const title = updateTitle(u.lines);
  return (
    <Press accessibilityRole="button" accessibilityLabel={`${title}, sign`} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: space.cardGap, borderRadius: radius.card, backgroundColor: color.card, ...shadow.card }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="edit_note" size={24} color={accent} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={text.row}>{title}</Text>
        <Text numberOfLines={1} style={[text.meta, { fontVariant: ['tabular-nums'] }]}>{u.starts_on <= today ? `Sign before ${dayLabel(u.sign_by)}` : `Starts ${dayLabel(u.starts_on)}`}</Text>
      </View>
      <View style={{ height: 34, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: accent, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 15, fontWeight: '700', color: color.white }}>Sign</Text>
      </View>
    </Press>
  );
}
