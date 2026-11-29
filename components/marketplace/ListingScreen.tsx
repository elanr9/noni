// A campaign as a creator sees it, and the two steps that follow on the same
// screen: read and sign the company's agreement, then the receipt. Applying
// and signing are one act; an invite is signed the same way and lands the
// creator in the company at once.
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import {
  campaignFacts,
  coverColor,
  dayLabel,
  hasViewPay,
  isFullName,
  missingToApply,
  payRangeLabel,
  standing,
  type CreatorResume,
  type FeedListing,
  type TopPost,
} from '../../lib/marketplace';
import { color, radius, space, text } from '../../theme/v2';
import { Button, Card, Chip, Field, Icon, IconButton, Press, Screen } from '../v2';
import { PayBlock } from './CampaignCard';
import { openReport } from '../../lib/moderation';
import { BrandButton, brandAccent } from './creator/BrandButton';
import { EarnChart } from './creator/EarnChart';
import { FactPills } from './creator/FactPills';
import { LogoTile } from './creator/LogoTile';
import { TopPosts, type ThumbSource } from './creator/TopPosts';
import { ThreadSheet, type ThreadSource } from './MessageThread';
import { ContractText, NicheTags, UnreadDot } from './parts';
import { SignaturePad, isDrawn } from './SignaturePad';

export type SignResult = { status: string; start_date: string | null };

export interface ListingScreenProps {
  listing: FeedListing;
  resume: CreatorResume | null;
  /** The name on the account, offered as the signature. */
  defaultName: string;
  /** Legal details are on file (migration 181). Applying and signing wait for them. */
  legalReady?: boolean;
  /** Open the one-time legal setup. */
  onLegal?: () => void;
  /** Start on the signing step (dev preview). */
  initialStep?: Step;
  /** One tap: nothing is signed until the company accepts. */
  onApply: () => Promise<SignResult>;
  /** Signs the agreement made for this creator (after an accept or an invite). */
  onSign: (signedName: string, signature: string) => Promise<SignResult>;
  onWithdraw: () => Promise<void>;
  onEditProfile: () => void;
  /** Open the company's side of the app after joining. */
  onEnterCompany: () => void;
  onBack: () => void;
  /** Unread messages from the company on this application. */
  unread?: number;
  /** The thread was opened, so the dot goes. */
  onMessagesRead?: () => void;
  /** Where the thread reads and writes (dev preview); the server by default. */
  messages?: ThreadSource;
  /** Start with the thread open (dev preview). */
  initialThread?: boolean;
  /** The company's most viewed live posts; the strip is left out when there are none. */
  topPosts?: TopPost[];
  /** Where the strip's pictures come from (dev preview); the public post link by default. */
  topPostThumb?: ThumbSource;
}

type Step = 'view' | 'sign' | 'done';

export function ListingScreen({ listing: l, resume, defaultName, legalReady = true, onLegal, initialStep = 'view', onApply, onSign, onWithdraw, onEditProfile, onEnterCompany, onBack, unread = 0, onMessagesRead, messages, initialThread = false, topPosts, topPostThumb }: ListingScreenProps) {
  // Accepted and not signed yet: the agreement is the first thing they see.
  const [step, setStep] = useState<Step>(l.application_status === 'offered' ? 'sign' : initialStep);
  const [name, setName] = useState(defaultName);
  const [signature, setSignature] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SignResult | null>(null);
  const [threadOpen, setThreadOpen] = useState(initialThread);
  const [seen, setSeen] = useState(false);
  const [readAll, setReadAll] = useState(false);

  const invited = l.application_status === 'invited';
  const offered = l.application_status === 'offered';
  // An invite or an accepted application carries this creator's own agreement.
  const signing = invited || offered;
  const missing = missingToApply(resume);
  const state = standing(l);

  const sign = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await onSign(name.trim().replace(/\s+/g, ' '), signature);
      setResult(r);
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not go through. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await onApply();
      setResult(r);
      setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not go through. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (step === 'done' && result) {
    const joined = result.status === 'accepted';
    // The company said yes while the creator was still on the page: the agreement is next.
    const acceptedNow = result.status === 'offered';
    const start = dayLabel(result.start_date);
    return (
      <Screen
        white
        footer={
          joined ? (
            <BrandButton brand={l.brand_color} label={`Open ${l.company_name}`} onPress={onEnterCompany} />
          ) : acceptedNow ? (
            <BrandButton brand={l.brand_color} label="Sign agreement" onPress={() => setStep('sign')} />
          ) : (
            <Button variant="quiet" label="Back" onPress={onBack} />
          )
        }
      >
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <View style={{ marginBottom: 20 }}>
            <LogoTile name={l.company_name} logoPath={l.logo_path} brandColor={l.brand_color} companyId={l.company_id} size={88} />
            <Animated.View entering={FadeIn.delay(160).duration(180)} style={{ position: 'absolute', right: -12, bottom: -12, width: 40, height: 40, borderRadius: radius.pill, backgroundColor: color.green, borderWidth: 4, borderColor: color.card, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="check" size={22} weight={700} color={color.white} />
            </Animated.View>
          </View>
          <Animated.Text entering={FadeInDown.delay(120).duration(260)} style={[text.title, { fontSize: 28, lineHeight: 34, textAlign: 'center' }]}>{joined ? `You are in with ${l.company_name}` : acceptedNow ? `${l.company_name} accepted you` : 'Applied'}</Animated.Text>
          {joined && start ? (
            <Text style={[text.body, { color: color.grey4, textAlign: 'center', marginTop: 10 }]}>First post due {start}</Text>
          ) : null}
        </View>
      </Screen>
    );
  }

  if (step === 'sign' && !legalReady) {
    return (
      <Screen white back={() => setStep('view')} footer={<Button label="Start" onPress={onLegal} />}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <View style={{ width: 72, height: 72, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
            <Icon name="badge" size={36} color={color.blueDeep} />
          </View>
          <Text style={[text.title, { fontSize: 28, lineHeight: 34, textAlign: 'center' }]}>Legal details first</Text>
        </View>
      </Screen>
    );
  }

  if (step === 'sign') {
    const ready = isFullName(name) && isDrawn(signature) && !busy;
    return (
      <Screen
        white
        back={() => setStep('view')}
        title={l.contract_title}
        footer={<BrandButton brand={l.brand_color} label={busy ? 'Submitting' : 'Submit'} disabled={!ready} onPress={sign} />}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView scrollEnabled={!drawing} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <LogoTile name={l.company_name} logoPath={l.logo_path} brandColor={l.brand_color} companyId={l.company_id} size={48} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={text.row}>{l.company_name}</Text>
                <Text numberOfLines={1} style={[text.meta, { fontSize: 14, fontVariant: ['tabular-nums'] }]}>{payRangeLabel(l)}</Text>
              </View>
            </View>
            <PayBlock terms={l} />
            <View style={{ backgroundColor: color.grey1, borderRadius: radius.card, padding: 16, marginBottom: 20 }}>
              <ContractText body={l.contract_body} />
            </View>

            <Text style={[text.meta, { marginBottom: 6 }]}>Your full legal name</Text>
            <SignatureField value={name} onChange={setName} />

            <Text style={[text.meta, { marginBottom: 6, marginTop: 4 }]}>Signature</Text>
            <SignaturePad value={signature} onChange={setSignature} onDrawing={setDrawing} />
            {error ? <Text style={[text.body, { color: color.pink }]}>{error}</Text> : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </Screen>
    );
  }

  // ------------------------------------------------------------- the campaign
  const start = dayLabel(l.start_date);
  const closed = l.status !== 'open' && !signing;
  const full = l.spots_left === 0;
  const accent = brandAccent(l.brand_color);
  // One thread per application: there is one to open once the creator applied or was invited.
  const canMessage = !!l.application_id && (l.application_status === 'applied' || signing || l.application_status === 'accepted');
  let footer: React.ReactNode = null;
  if (l.application_status === 'accepted' || l.is_member) {
    footer = <BrandButton brand={l.brand_color} label={`Open ${l.company_name}`} onPress={onEnterCompany} />;
  } else if (l.application_status === 'applied') {
    footer = (
      <Button
        label={busy ? 'Withdrawing' : 'Withdraw application'}
        variant="quiet"
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          try {
            await onWithdraw();
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  } else if (signing) {
    footer = <BrandButton brand={l.brand_color} label="Sign agreement" onPress={() => setStep('sign')} />;
  } else if (closed || full) {
    footer = null;
  } else if (missing.length > 0) {
    footer = <Button label="Finish your profile" variant="secondary" onPress={onEditProfile} />;
  } else if (!legalReady && onLegal) {
    // The profile is the application; legal details are the one other thing asked first.
    footer = <Button label="Add legal details" variant="secondary" onPress={onLegal} />;
  } else {
    footer = <BrandButton brand={l.brand_color} label={busy ? 'Applying' : 'Apply'} disabled={busy} onPress={apply} />;
  }
  // Closed or full with nothing to act on: say so where the chip goes.
  const chip = state ?? (closed ? { label: 'Closed', tone: 'grey' as const } : full ? { label: 'Full', tone: 'grey' as const } : null);
  const facts = campaignFacts(l);

  return (
    <Screen
      back={onBack}
      footer={footer}
      right={<IconButton name="flag" label="Report or block" onPress={() => openReport({ kind: 'listing', targetId: l.id, block: { companyId: l.company_id, label: l.company_name }, onBlocked: onBack })} />}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: 4, marginBottom: 14 }}>
          <LogoTile name={l.company_name} logoPath={l.logo_path} brandColor={l.brand_color} companyId={l.company_id} size={76} />
          {chip ? <Chip label={chip.label} tone={chip.tone} /> : null}
        </View>
        <Text style={[text.title, { fontSize: 30, lineHeight: 34 }]}>{l.company_name}</Text>
        {l.title && l.title !== l.company_name ? <Text style={[text.row, { marginTop: 6 }]}>{l.title}</Text> : null}
        {l.tagline ? <Text style={[text.body, { color: color.grey4, lineHeight: 21, marginTop: 4 }]}>{l.tagline}</Text> : null}
        <View style={{ height: 18 }} />

        {l.application_status === 'accepted' && start ? (
          <Card style={{ backgroundColor: color.greenTint }}>
            <Text style={[text.row, { color: color.green }]}>First post due {start}</Text>
          </Card>
        ) : null}
        {offered ? (
          <Card onPress={() => setStep('sign')} style={{ backgroundColor: color.greenTint, flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[text.row, { color: color.green, flex: 1 }]}>{l.company_name} accepted you</Text>
            <Icon name="chevron_right" size={22} color={color.green} />
          </Card>
        ) : null}
        {error && step === 'view' ? <Text style={[text.body, { color: color.pink, marginBottom: 12 }]}>{error}</Text> : null}
        {l.application_status === 'applied' ? (
          <Card style={{ backgroundColor: color.amberTint }}>
            <Text style={[text.row, { color: color.amber }]}>Waiting on {l.company_name}</Text>
          </Card>
        ) : null}
        {invited && l.invite_message ? (
          <Card style={{ backgroundColor: color.purpleTint }}>
            <Text style={[text.meta, { color: color.purple, fontWeight: '700', marginBottom: 4 }]}>{l.company_name} wrote</Text>
            <Text style={[text.body, { color: color.ink }]}>{l.invite_message}</Text>
          </Card>
        ) : null}

        {canMessage ? (
          <Card onPress={() => setThreadOpen(true)} pad={12} accessibilityLabel={unread > 0 && !seen ? 'Messages, unread' : 'Messages'} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View>
              <View style={{ width: 36, height: 36, borderRadius: radius.pill, backgroundColor: color.grey1, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="chat_bubble" size={18} color={accent} />
              </View>
              {unread > 0 && !seen ? <UnreadDot style={{ position: 'absolute', top: -3, right: -3 }} /> : null}
            </View>
            <Text style={[text.row, { flex: 1 }]}>Messages</Text>
            <Icon name="chevron_right" size={22} color={color.grey3} />
          </Card>
        ) : null}

        {l.about ? (
          <Card>
            <Text style={[text.card, { marginBottom: 8 }]}>About</Text>
            <Text style={[text.body, { lineHeight: 22 }]}>{l.about}</Text>
          </Card>
        ) : null}

        {topPosts && topPosts.length > 0 ? (
          <Card>
            <Text style={[text.card, { marginBottom: 12 }]}>Top posts</Text>
            <TopPosts posts={topPosts} tint={coverColor(l.brand_color)} thumb={topPostThumb} />
          </Card>
        ) : null}

        <Card>
          <Text style={[text.card, { marginBottom: 12 }]}>{hasViewPay(l) ? 'What you could earn' : 'Pay'}</Text>
          <EarnChart terms={l} accent={accent} />
          <FactPills facts={facts} platforms={l.platforms} style={{ marginTop: hasViewPay(l) ? 16 : 0 }} />
        </Card>

        {l.requirements || l.niches.length > 0 ? (
          <Card>
            <Text style={[text.card, { marginBottom: 8 }]}>Who they want</Text>
            {l.requirements ? <Text style={[text.body, { lineHeight: 22, marginBottom: l.niches.length > 0 ? 12 : 0 }]}>{l.requirements}</Text> : null}
            <NicheTags niches={l.niches} highlight={resume?.niches ?? []} max={8} />
          </Card>
        ) : null}

        <Card>
          <Text style={[text.card, { marginBottom: 8 }]}>{l.contract_title}</Text>
          <ContractText body={l.contract_body} lines={readAll ? undefined : signing ? 8 : 5} />
          {readAll ? null : (
            <Press onPress={() => setReadAll(true)} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'flex-start', marginTop: 10 }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: accent }}>Read all</Text>
            </Press>
          )}
          {l.application_status === 'accepted' && l.signed_at ? (
            <Text style={[text.meta, { marginTop: 10 }]}>Signed {dayLabel(l.signed_at) ?? ''}</Text>
          ) : null}
        </Card>
      </ScrollView>
      <ThreadSheet
        applicationId={threadOpen && canMessage ? l.application_id : null}
        title={l.company_name}
        tint={l.brand_color}
        source={messages}
        onRead={() => {
          setSeen(true);
          onMessagesRead?.();
        }}
        onClose={() => setThreadOpen(false)}
      />
    </Screen>
  );
}

/** The typed name that stands as the signature. */
function SignatureField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field value={value} onChange={onChange} placeholder="First and last name" autoCapitalize="words" autoCorrect={false} maxLength={80} />
  );
}
