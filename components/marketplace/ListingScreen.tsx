// A campaign as a creator sees it: one page with the company, what a month
// pays and a short rundown, with a few example posts behind Examples. Apply
// asks one thing, why this company, and sends it with the application. The
// two steps that follow are on the same screen: read and sign the company's
// agreement, then the receipt. An invite is signed the same way and lands
// the creator in the company at once.
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import {
  campaignLinks,
  coverColor,
  dayLabel,
  fitScore,
  isFullName,
  missingToApply,
  monthRangeLabel,
  spotsLabel,
  standing,
  type CreatorResume,
  type FeedListing,
  type ListingBrief,
  type TopPost,
} from '../../lib/marketplace';
import { color, radius, shadow, space, text } from '../../theme/v2';
import { Button, Card, Icon, IconButton, Press, Screen, Sheet } from '../v2';
import { PayNotes } from './CampaignCard';
import { openReport } from '../../lib/moderation';
import { BrandButton, brandAccent } from './creator/BrandButton';
import { CampaignHead, ExamplePosts, PayCard, Requirements } from './creator/CampaignPage';
import { LogoTile } from './creator/LogoTile';
import { TopPosts, type ThumbSource } from './creator/TopPosts';
import { ThreadSheet, type ThreadSource } from './MessageThread';
import { ContractText, UnreadDot } from './parts';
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
  /** Sends the application with the creator's answer to why this company. Nothing is signed until the company accepts. */
  onApply: (why: string) => Promise<SignResult>;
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
  /** The company's most viewed live posts, shown with the example posts; left out when there are none. */
  topPosts?: TopPost[];
  /** Where the strip's pictures come from (dev preview); the public post link by default. */
  topPostThumb?: ThumbSource;
  /** The company's outlines, shown as example posts; Examples is left out when there are none. */
  briefs?: ListingBrief[];
  /** Start with the example posts open (dev preview). */
  initialBrief?: boolean;
  /** Start with the apply question open (dev preview). */
  initialApply?: boolean;
}

/** The server keeps this much of the answer. */
const WHY_MAX = 600;

type Step = 'view' | 'sign' | 'done';

export function ListingScreen({ listing: l, resume, defaultName, legalReady = true, onLegal, initialStep = 'view', onApply, onSign, onWithdraw, onEditProfile, onEnterCompany, onBack, unread = 0, onMessagesRead, messages, initialThread = false, topPosts, topPostThumb, briefs, initialBrief = false, initialApply = false }: ListingScreenProps) {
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
  const [briefOpen, setBriefOpen] = useState(initialBrief);
  const [applyOpen, setApplyOpen] = useState(initialApply);
  const [why, setWhy] = useState('');
  const [contractOpen, setContractOpen] = useState(false);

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
      const r = await onApply(why.trim());
      setResult(r);
      setApplyOpen(false);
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
    // One page, nothing to scroll: who it is with, the contract behind one card, and the line to sign on.
    return (
      <Screen back={offered ? onBack : () => setStep('view')} footer={<BrandButton brand={l.brand_color} label={busy ? 'Signing' : 'Sign'} disabled={!ready} onPress={sign} />}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          {/* It fits one screen; on a phone too short for it the page scrolls rather than cut the signature off. */}
          <ScrollView scrollEnabled={!drawing} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingBottom: 16 }}>
            <View style={{ flex: 1, minHeight: 136, alignItems: 'center', justifyContent: 'center', paddingBottom: 12 }}>
              <LogoTile name={l.company_name} logoPath={l.logo_path} brandColor={l.brand_color} companyId={l.company_id} size={68} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ marginTop: 12, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: color.ink, textAlign: 'center' }}>
                {l.company_name}
              </Text>
              <Text style={{ marginTop: 2, fontSize: 16, lineHeight: 22, fontWeight: '600', color: color.grey4, fontVariant: ['tabular-nums'] }}>{monthRangeLabel(l)}/month</Text>
            </View>

            <PayNotes terms={l} tile={color.card} style={{ marginBottom: space.cardGap }} />

            <Press accessibilityRole="button" accessibilityLabel="View contract" onPress={() => setContractOpen(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, marginBottom: space.cardGap, borderRadius: 20, backgroundColor: color.card, ...shadow.card }}>
              <View style={{ width: 48, height: 48, borderRadius: 15, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="description" size={24} color={color.blue} />
              </View>
              <Text style={{ flex: 1, fontSize: 18, lineHeight: 23, fontWeight: '800', letterSpacing: -0.3, color: color.ink }}>View contract</Text>
              <Icon name="chevron_right" size={24} color={color.grey3} />
            </Press>

            {/* The signature block as it sits on paper: the line to sign on, the name printed under it. */}
            <View style={{ borderRadius: 20, backgroundColor: color.card, ...shadow.card }}>
              <View>
                <SignaturePad bare value={signature} onChange={setSignature} onDrawing={setDrawing} />
                {signature ? null : (
                  <Text pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 58, textAlign: 'center', fontSize: 20, fontWeight: '700', color: drawing ? 'transparent' : color.grey3 }}>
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
                style={{ height: 52, paddingHorizontal: 18, margin: 0, fontSize: 17, fontWeight: '700', color: color.ink }}
              />
            </View>
            {error ? <Text style={[text.body, { color: color.pink, marginTop: 10 }]}>{error}</Text> : null}
          </ScrollView>
        </KeyboardAvoidingView>

        <Sheet open={contractOpen} onClose={() => setContractOpen(false)} title={l.contract_title} footer={<Button variant="quiet" label="Close" onPress={() => setContractOpen(false)} />}>
          <PayNotes terms={l} style={{ marginBottom: 20 }} />
          <ContractText body={l.contract_body} />
        </Sheet>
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
    footer = (
      <BrandButton
        brand={l.brand_color}
        label="Apply"
        onPress={() => {
          setError(null);
          setApplyOpen(true);
        }}
      />
    );
  }
  // Closed or full with nothing to act on: say so where the chip goes.
  const fit = fitScore(resume, l);
  const chip = state ?? (closed ? { label: 'Closed', tone: 'grey' as const } : full ? { label: 'Full', tone: 'grey' as const } : fit !== null ? { label: `${fit}% fit`, tone: 'grey' as const } : null);
  const links = campaignLinks(l);
  const posts = topPosts && topPosts.length > 0 ? <TopPosts compact posts={topPosts} tint={coverColor(l.brand_color)} thumb={topPostThumb} /> : null;
  const examples = (briefs ?? []).slice(0, 3);
  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);

  return (
    <Screen
      back={onBack}
      footer={footer}
      right={<IconButton name="flag" label="Report or block" onPress={() => openReport({ kind: 'listing', targetId: l.id, block: { companyId: l.company_id, label: l.company_name }, onBlocked: onBack })} />}
    >
      {/* One page: the pay card takes the height that is left. It only scrolls on a screen too short to hold it. */}
      <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingBottom: 4 }}>
        <CampaignHead
          name={l.company_name}
          logoPath={l.logo_path}
          brandColor={l.brand_color}
          companyId={l.company_id}
          line={l.tagline || (l.title !== l.company_name ? l.title : null)}
          links={links}
          chip={chip}
          accent={accent}
          onLink={open}
          style={{ marginTop: 2, marginBottom: 16 }}
        />

        {l.application_status === 'accepted' && start ? (
          <Card pad={12} style={{ backgroundColor: color.greenTint }}>
            <Text style={[text.row, { color: color.green }]}>First post due {start}</Text>
          </Card>
        ) : null}
        {offered ? (
          <Card pad={12} onPress={() => setStep('sign')} style={{ backgroundColor: color.greenTint, flexDirection: 'row', alignItems: 'center' }}>
            <Text style={[text.row, { color: color.green, flex: 1 }]}>{l.company_name} accepted you</Text>
            <Icon name="chevron_right" size={22} color={color.green} />
          </Card>
        ) : null}
        {error && step === 'view' && !applyOpen ? <Text style={[text.body, { color: color.pink, marginBottom: 12 }]}>{error}</Text> : null}
        {invited && l.invite_message ? (
          <Card pad={12} style={{ backgroundColor: color.purpleTint }}>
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

        {/* The pay: what a month comes to, the month drawn, and what one post pays. It takes the height that is left. */}
        <PayCard terms={l} accent={accent} style={{ flexGrow: 1 }} />

        {/* The rundown: the company's own lines, how much work, when. */}
        <Requirements
          requirements={l.requirements}
          terms={l}
          startDays={l.start_days}
          minAge={l.min_age}
          platforms={l.platforms}
          spots={l.spots !== null && l.spots_left !== null && l.spots_left > 0 ? spotsLabel(l) : null}
          accent={accent}
          onExamples={examples.length > 0 || posts ? () => setBriefOpen(true) : undefined}
        />
      </ScrollView>

      <Sheet open={briefOpen && (examples.length > 0 || !!posts)} onClose={() => setBriefOpen(false)} title="Example posts">
        <ExamplePosts posts={examples} brandColor={l.brand_color} />
        {posts ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: examples.length > 0 ? 16 : 0 }}>
            <Text style={text.row}>Top posts</Text>
            {posts}
          </View>
        ) : null}
      </Sheet>
      {/* Apply asks one thing. The answer goes to the company with the application. */}
      <Sheet
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        title={`Why ${l.company_name}?`}
        footer={<BrandButton brand={l.brand_color} label={busy ? 'Applying' : 'Apply'} disabled={busy || why.trim().length < 2} onPress={apply} />}
      >
        <TextInput
          value={why}
          onChangeText={(v) => setWhy(v.slice(0, WHY_MAX))}
          autoFocus
          multiline
          placeholder="Why you want to work with them"
          placeholderTextColor={color.grey3}
          accessibilityLabel={`Why you want to work with ${l.company_name}`}
          style={{ minHeight: 132, padding: 0, margin: 0, fontSize: 18, lineHeight: 26, color: color.ink, textAlignVertical: 'top' }}
        />
        {error ? <Text style={[text.body, { color: color.pink, marginTop: 8 }]}>{error}</Text> : null}
      </Sheet>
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
