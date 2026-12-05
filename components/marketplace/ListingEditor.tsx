// The company's campaign, edited on the page creators read. The screen is
// that page, drawn from the same parts: tap the company, the pay or the
// requirements and a sheet opens with only that part's fields. The page
// behind redraws as they type. Colour, niches and the agreement are behind
// the button at the top. One Save.
import { useState, type ReactNode } from 'react';
import { ScrollView, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { BRAND_COLORS, NICHES, PAY_FLOORS, PLATFORMS, campaignLinks, coverColor, monthRangeLabel, postDays, siteAddress, socialHandle, type CampaignTerms, type Listing } from '../../lib/marketplace';
import type { ListingPatch } from '../../lib/marketplace-api';
import { color, num, radius, shadow, space, text } from '../../theme/v2';
import { Button, Icon, IconButton, Press, Screen, Sheet, Toggle, tap } from '../v2';
import { DAY_LETTERS, DAY_NAMES } from '../../lib/v2-format';
import { brandAccent } from './creator/BrandButton';
import { CampaignHead, PayCard, Requirements } from './creator/CampaignPage';
import { Pills } from './parts';

export type { ListingPatch };
/** The part of the campaign being edited. */
export type EditorPart = 'company' | 'pay' | 'requirements' | 'more';

export interface ListingEditorProps {
  listing: Listing;
  companyName: string;
  logoPath?: string | null;
  /** The sheet it opens on (dev preview). */
  startPart?: EditorPart;
  onSave: (patch: ListingPatch) => Promise<void>;
  onBack: () => void;
}

const digits = (v: string) => v.replace(/[^0-9]/g, '');
/** Digits with at most one point and two decimals. */
const dollars = (v: string) => {
  const [whole = '', ...rest] = v.replace(/[^0-9.]/g, '').split('.');
  return rest.length > 0 ? `${whole.slice(0, 5)}.${rest.join('').slice(0, 2)}` : whole.slice(0, 5);
};
const fromCents = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
const toCents = (v: string, floor = 0) => Math.max(floor, Math.round((Number(v) || 0) * 100));

export function ListingEditor({ listing, companyName, logoPath, startPart, onSave, onBack }: ListingEditorProps) {
  const [part, setPart] = useState<EditorPart | null>(startPart ?? null);
  const [title, setTitle] = useState(listing.title);
  const [tagline, setTagline] = useState(listing.tagline ?? '');
  const [requirements, setRequirements] = useState(listing.requirements ?? '');
  const [website, setWebsite] = useState(listing.website ?? '');
  const [tiktok, setTiktok] = useState(listing.tiktok ?? '');
  const [instagram, setInstagram] = useState(listing.instagram ?? '');
  const [niches, setNiches] = useState<string[]>(listing.niches);
  const [platforms, setPlatforms] = useState<string[]>(listing.platforms);
  const [brand, setBrand] = useState<string | null>(listing.brand_color ? coverColor(listing.brand_color) : null);
  const [dayMin, setDayMin] = useState(listing.posts_per_day_min);
  const [dayMax, setDayMax] = useState(Math.max(listing.posts_per_day_min, listing.posts_per_day_max));
  const [days, setDays] = useState<number[]>(() => postDays(listing));
  const [spots, setSpots] = useState(listing.spots != null ? String(listing.spots) : '');
  const [startDays, setStartDays] = useState(String(listing.start_days));
  const [minAge, setMinAge] = useState(String(listing.min_age));
  const [video, setVideo] = useState(fromCents(listing.video_post_cents));
  const [slideshow, setSlideshow] = useState(fromCents(listing.static_post_cents));
  const [minViews, setMinViews] = useState(String(listing.min_views));
  const [perK, setPerK] = useState(fromCents(listing.cents_per_1k_views));
  const [cap, setCap] = useState(fromCents(listing.view_pay_cap_cents));
  const [contractTitle, setContractTitle] = useState(listing.contract_title);
  const [extra, setExtra] = useState(listing.extra_terms ?? '');
  const [open, setOpen] = useState(listing.status === 'open');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (list: string[], set: (v: string[]) => void) => (k: string) => set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

  const terms: CampaignTerms = {
    posts_per_day_min: dayMin,
    posts_per_day_max: dayMax,
    post_days: days,
    video_post_cents: toCents(video, PAY_FLOORS.video_post_cents),
    static_post_cents: toCents(slideshow, PAY_FLOORS.static_post_cents),
    cents_per_1k_views: toCents(perK, PAY_FLOORS.cents_per_1k_views),
    view_pay_cap_cents: toCents(cap),
    min_views: Number(minViews) || 0,
  };
  const spotCount = spots ? Math.max(1, Number(spots)) : null;
  const firstPostDays = Math.min(60, Number(startDays) || 0);
  const age = Math.max(18, Number(minAge) || 18);
  const accent = brandAccent(brand);
  const links = campaignLinks({ company_website: website, company_tiktok: tiktok, company_instagram: instagram });

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSave({
        ...terms,
        title: title.trim() || companyName,
        tagline: tagline.trim(),
        requirements: requirements.trim(),
        // The server keeps a bare address and bare handles; a pasted profile link is fine.
        website: website.trim(),
        tiktok: tiktok.trim(),
        instagram: instagram.trim(),
        niches,
        platforms,
        ...(brand ? { brand_color: brand } : {}),
        spots: spotCount,
        start_days: firstPostDays,
        min_age: age,
        contract_title: contractTitle.trim(),
        // The standard terms are fixed (migration 187); the company adds its own section under them.
        extra_terms: extra.trim(),
        status: open ? 'open' : listing.status === 'open' ? 'paused' : listing.status,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const close = () => setPart(null);
  const done = <Button label="Done" onPress={close} />;

  return (
    <Screen
      back={onBack}
      title="Your campaign"
      right={<IconButton name="tune" label="Color, niches and agreement" onPress={() => setPart('more')} />}
      footer={<Button label={busy ? 'Saving' : 'Save'} disabled={busy} onPress={save} />}
    >
      <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingBottom: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 44, marginBottom: 10 }}>
          <Text style={[text.row, { flex: 1 }]}>Open to creators</Text>
          <Toggle
            on={open}
            onChange={(v) => {
              setOpen(v);
              setError(null);
            }}
            accessibilityLabel="Open to creators"
          />
        </View>

        <Editable label="Edit company" onPress={() => setPart('company')} plain style={{ marginBottom: 16 }}>
          <CampaignHead
            name={companyName}
            logoPath={logoPath ?? null}
            brandColor={brand}
            companyId={listing.company_id}
            line={tagline.trim() || 'Add one line about you'}
            links={links}
            accent={accent}
            style={{ paddingRight: 40 }}
          />
        </Editable>

        <Editable label="Edit pay" onPress={() => setPart('pay')} low style={{ flexGrow: 1 }}>
          <PayCard terms={terms} accent={accent} chartHeight={120} style={{ flexGrow: 1, marginBottom: 0 }} />
        </Editable>

        <Editable label="Edit requirements" onPress={() => setPart('requirements')}>
          <Requirements requirements={requirements} terms={terms} startDays={firstPostDays} minAge={age} platforms={platforms} spots={spotCount ? `${spotCount} wanted` : null} accent={accent} style={{ marginBottom: 0 }} />
        </Editable>

        {error ? <Text style={[text.body, { color: color.pink, marginBottom: 12 }]}>{error}</Text> : null}
      </ScrollView>

      <Sheet open={part === 'company'} onClose={close} title="Company" footer={done}>
        <Line label="One line about you" value={tagline} onChange={setTagline} maxLength={140} multiline autoFocus />
        <Line label="Website" value={website} onChange={setWebsite} onBlur={() => setWebsite((v) => siteAddress(v) ?? v.trim())} keyboardType="url" plainText maxLength={200} />
        <Line label="TikTok" prefix="@" value={tiktok} onChange={(v) => setTiktok(v.replace(/^@+/, '').replace(/\s/g, '').slice(0, 120))} onBlur={() => setTiktok((v) => socialHandle(v) ?? '')} plainText />
        <Line label="Instagram" prefix="@" value={instagram} onChange={(v) => setInstagram(v.replace(/^@+/, '').replace(/\s/g, '').slice(0, 120))} onBlur={() => setInstagram((v) => socialHandle(v) ?? '')} plainText />
        <Line label="Campaign name" value={title} onChange={setTitle} maxLength={80} last />
      </Sheet>

      <Sheet open={part === 'pay'} onClose={close} title={`${monthRangeLabel(terms)}/month`} footer={done}>
        <Group label="Posts a day">
          <Stepper
            label="From"
            value={dayMin}
            onChange={(v) => {
              setDayMin(v);
              if (v > dayMax) setDayMax(v);
            }}
          />
          <Stepper
            label="To"
            value={dayMax}
            onChange={(v) => {
              setDayMax(v);
              if (v < dayMin) setDayMin(v);
            }}
          />
        </Group>
        <Group label="On">
          {DAY_LETTERS.map((letter, d) => {
            const on = days.includes(d);
            return (
              <Press
                key={d}
                accessibilityRole="button"
                accessibilityLabel={DAY_NAMES[d]}
                accessibilityState={{ selected: on }}
                // The last day stays on: a campaign posts on at least one.
                onPress={() => setDays((cur) => (cur.includes(d) ? (cur.length > 1 ? cur.filter((x) => x !== d) : cur) : [...cur, d].sort((a, b) => a - b)))}
                style={{ flex: 1, height: 44, borderRadius: radius.option, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.blue : color.grey1 }}
              >
                <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: on ? color.white : color.grey4 }}>{letter}</Text>
              </Press>
            );
          })}
        </Group>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          <Amount label="A video" value={video} onChange={setVideo} floorCents={PAY_FLOORS.video_post_cents} />
          <Amount label="A slideshow" value={slideshow} onChange={setSlideshow} floorCents={PAY_FLOORS.static_post_cents} />
        </View>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          <Amount label="Per 1,000 views" value={perK} onChange={setPerK} floorCents={PAY_FLOORS.cents_per_1k_views} />
          <Amount label="View pay cap a post" value={cap} onChange={setCap} floorCents={0} />
        </View>
        <Line label="Views before a post is paid" value={minViews} onChange={(v) => setMinViews(digits(v).slice(0, 7))} onBlur={() => setMinViews((v) => String(Number(v) || 0))} keyboardType="number-pad" last />
      </Sheet>

      <Sheet open={part === 'requirements'} onClose={close} title="Requirements" footer={done}>
        <Line label="Who you want, one per line" value={requirements} onChange={(v) => setRequirements(v.slice(0, 1000))} multiline tall autoFocus />
        <View style={{ flexDirection: 'row', gap: 16 }}>
          <Line label="Days to first post" value={startDays} onChange={(v) => setStartDays(digits(v).slice(0, 2))} keyboardType="number-pad" style={{ flex: 1 }} />
          <Line label="Minimum age" value={minAge} onChange={(v) => setMinAge(digits(v).slice(0, 2))} onBlur={() => setMinAge(String(age))} keyboardType="number-pad" style={{ flex: 1 }} />
        </View>
        <Line label="Creators wanted" value={spots} onChange={(v) => setSpots(digits(v).slice(0, 4))} keyboardType="number-pad" placeholder="No limit" />
        <Text style={[text.meta, { marginBottom: 8 }]}>Where they post</Text>
        <Pills onWhite options={PLATFORMS} value={platforms} onToggle={toggle(platforms, setPlatforms)} style={{ marginBottom: 4 }} />
      </Sheet>

      <Sheet open={part === 'more'} onClose={close} title="More" footer={done}>
        <Text style={[text.meta, { marginBottom: 10 }]}>Color</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 }}>
          {BRAND_COLORS.map((hex) => {
            const on = brand === hex;
            return (
              <Press key={hex} onPress={() => setBrand(hex)} haptic={!on} hitSlop={3} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`Color ${hex}`} style={{ width: 34, height: 34, borderRadius: radius.pill, backgroundColor: hex, alignItems: 'center', justifyContent: 'center' }}>
                {on ? (
                  <Animated.View entering={FadeIn.duration(180)}>
                    <Icon name="check" size={20} weight={700} color={color.white} />
                  </Animated.View>
                ) : null}
              </Press>
            );
          })}
        </View>
        <Text style={[text.meta, { marginBottom: 10 }]}>Niches</Text>
        <Pills onWhite options={NICHES} value={niches} onToggle={toggle(niches, setNiches)} style={{ marginBottom: 20 }} />
        <Line label="Agreement title" value={contractTitle} onChange={setContractTitle} maxLength={80} />
        <Line label="Your extra terms" value={extra} onChange={(v) => setExtra(v.slice(0, 4000))} multiline tall />
        <Text accessibilityLabel="Agreement" style={{ fontSize: 14, lineHeight: 20, color: color.grey4 }}>
          {listing.contract_body}
        </Text>
      </Sheet>
    </Screen>
  );
}

/** A part of the page that opens its fields on tap, marked with a pencil in the corner. */
function Editable({ label, onPress, plain, low, style, children }: { label: string; onPress: () => void; /** Not a card: the pencil sits on the page. */ plain?: boolean; /** Pencil in the bottom corner, clear of a big number at the top. */ low?: boolean; style?: object; children: ReactNode }) {
  return (
    <Press onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[{ marginBottom: space.cardGap }, style]}>
      <View pointerEvents="none" style={{ flexGrow: 1 }}>
        {children}
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', ...(low ? { bottom: 14 } : { top: plain ? 0 : 12 }), right: plain ? 0 : 12, width: 32, height: 32, borderRadius: radius.pill, backgroundColor: plain ? color.card : color.grey1, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="edit" size={16} color={color.ink} />
      </View>
    </Press>
  );
}

/** One field in a sheet: a small label, the text, and a hairline under it. No box. */
function Line({
  label,
  value,
  onChange,
  onBlur,
  prefix,
  placeholder,
  keyboardType,
  maxLength,
  multiline,
  tall,
  plainText,
  autoFocus,
  last,
  style,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  prefix?: string;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  multiline?: boolean;
  /** A few lines of room from the start. */
  tall?: boolean;
  /** Handles and addresses: no capitals, no autocorrect. */
  plainText?: boolean;
  autoFocus?: boolean;
  last?: boolean;
  style?: object;
}) {
  return (
    <View style={[{ marginBottom: last ? 4 : 16, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: color.grey2 }, style]}>
      <Text style={[text.meta, { marginBottom: 4 }]}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 2 }}>
        {prefix ? <Text style={{ fontSize: 17, lineHeight: 24, color: color.grey4 }}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          placeholderTextColor={color.grey3}
          keyboardType={keyboardType}
          maxLength={maxLength}
          multiline={multiline}
          autoFocus={autoFocus}
          autoCapitalize={plainText ? 'none' : undefined}
          autoCorrect={plainText ? false : undefined}
          accessibilityLabel={label}
          style={{ flex: 1, padding: 0, margin: 0, fontSize: 17, lineHeight: 24, fontWeight: '500', color: color.ink, minHeight: tall ? 96 : 24, textAlignVertical: 'top', fontVariant: ['tabular-nums'] }}
        />
      </View>
    </View>
  );
}

/** A dollar amount; leaving the field lifts it to the floor. */
function Amount({ label, value, onChange, floorCents }: { label: string; value: string; onChange: (v: string) => void; floorCents: number }) {
  return (
    <Line
      label={label}
      prefix="$"
      value={value}
      onChange={(v) => onChange(dollars(v))}
      onBlur={() => {
        const cents = toCents(value, floorCents);
        if (cents !== Math.round((Number(value) || 0) * 100)) tap();
        onChange(fromCents(cents));
      }}
      keyboardType="decimal-pad"
      style={{ flex: 1 }}
    />
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={[text.meta, { marginBottom: 8 }]}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: label === 'On' ? 6 : 12 }}>{children}</View>
    </View>
  );
}

/** 1 to 7, one tap at a time. */
function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const step = (by: number) => {
    const next = Math.min(7, Math.max(1, value + by));
    if (next !== value) onChange(next);
  };
  return (
    <View style={{ flex: 1, height: 52, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 14, paddingRight: 8, backgroundColor: color.grey1, borderRadius: radius.option }}>
      <Text style={[text.meta, { flex: 1 }]}>{label}</Text>
      <StepButton icon="remove" label={`${label}, one less`} disabled={value <= 1} onPress={() => step(-1)} />
      <Text style={[num.sm, { width: 22, textAlign: 'center' }]}>{value}</Text>
      <StepButton icon="add" label={`${label}, one more`} disabled={value >= 7} onPress={() => step(1)} />
    </View>
  );
}

function StepButton({ icon, label, disabled, onPress }: { icon: 'add' | 'remove'; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} disabled={disabled} hitSlop={4} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={{ width: 34, height: 34, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1, ...shadow.card }}>
      <Icon name={icon} size={20} weight={700} color={color.ink} />
    </Press>
  );
}
