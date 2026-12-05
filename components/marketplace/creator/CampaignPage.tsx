// The parts of a campaign page: the company at the top, what a month pays,
// what the job asks, and a few example posts. The creator's page and the
// company's editor draw these same parts, so what a company edits is exactly
// what a creator reads.
import type { ReactNode } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  campaignAsks,
  coverColor,
  hasViewPay,
  isLightColor,
  monthRangeLabel,
  requirementLines,
  type CampaignLink,
  type CampaignTerms,
  type ListingBrief,
} from '../../../lib/marketplace';
import { money } from '../../../lib/v2-format';
import { color, radius, text, type Tone } from '../../../theme/v2';
import { Card, Chip, Icon, InstagramMark, Press, TikTokMark, type IconName } from '../../v2';
import { LogoTile } from './LogoTile';
import { MonthChart } from './MonthChart';

/** Logo, name, the company's one line and its links. */
export function CampaignHead({
  name,
  logoPath,
  brandColor,
  companyId,
  line,
  links,
  chip,
  accent,
  onLink,
  style,
}: {
  name: string;
  logoPath: string | null;
  brandColor: string | null;
  companyId: string;
  line?: string | null;
  links: CampaignLink[];
  chip?: { label: string; tone: Tone } | null;
  accent: string;
  /** Opens a link; without it the links are drawn but do nothing (the editor). */
  onLink?: (url: string) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 14 }, style]}>
      <LogoTile name={name} logoPath={logoPath} brandColor={brandColor} companyId={companyId} size={76} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={[text.card, { fontSize: 22, lineHeight: 26, flexShrink: 1 }]}>{name}</Text>
          {chip ? <Chip small label={chip.label} tone={chip.tone} /> : null}
        </View>
        {line ? <Text numberOfLines={2} style={[text.body, { fontSize: 14, lineHeight: 18, color: color.grey4, marginTop: 2 }]}>{line}</Text> : null}
        {links.length > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}>
            {links.map((k) => {
              const site = k.key === 'website';
              const pill: ViewStyle = site
                ? { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingLeft: 8, paddingRight: 10, borderRadius: radius.pill, backgroundColor: color.card, flexShrink: 1 }
                : { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' };
              const body = site ? (
                <>
                  <Icon name="public" size={15} color={accent} />
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '600', color: color.ink, flexShrink: 1 }}>{k.label}</Text>
                </>
              ) : k.key === 'tiktok' ? (
                <TikTokMark size={15} color={color.ink} />
              ) : (
                <InstagramMark size={14} color={color.ink} />
              );
              return onLink ? (
                <Press key={k.key} onPress={() => onLink(k.url)} accessibilityRole="link" accessibilityLabel={`${site ? 'Website' : k.key === 'tiktok' ? 'TikTok' : 'Instagram'}, ${k.label}`} hitSlop={6} style={pill}>
                  {body}
                </Press>
              ) : (
                <View key={k.key} style={pill}>
                  {body}
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** The pay: what a month comes to, big, the month drawn under it, then what one post pays. */
export function PayCard({ terms, accent, side, chartHeight, style }: { terms: CampaignTerms; accent: string; side?: ReactNode; chartHeight?: number; style?: StyleProp<ViewStyle> }) {
  const range = monthRangeLabel(terms);
  const viewPay = hasViewPay(terms);
  // A rate that is zero is left out: a campaign can pay on views alone (migration 226).
  const postPay = terms.video_post_cents > 0 || terms.static_post_cents > 0;
  const rates = [
    ...(terms.video_post_cents > 0 ? [{ value: money(terms.video_post_cents), label: 'a video' }] : []),
    ...(terms.static_post_cents > 0 ? [{ value: money(terms.static_post_cents), label: 'a slideshow' }] : []),
    ...(viewPay ? [{ value: `${postPay ? '+' : ''}${money(terms.cents_per_1k_views)}`, label: 'per 1k views' }, ...(postPay ? [] : [{ value: money(terms.view_pay_cap_cents), label: 'most a post' }])] : []),
  ];
  return (
    <Card style={style}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          accessibilityLabel={`${range} a month`}
          style={{ flex: 1, fontSize: range.length > 9 ? 40 : 46, lineHeight: 52, fontWeight: '800', letterSpacing: -1.4, color: color.green, fontVariant: ['tabular-nums'] }}
        >
          {range}
          <Text style={{ fontSize: 17, fontWeight: '600', letterSpacing: 0, color: color.grey4 }}>{'\u2009'}/month</Text>
        </Text>
        {side}
      </View>
      <MonthChart terms={terms} accent={accent} minHeight={chartHeight} />
      <View style={{ flexDirection: 'row', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: color.grey1 }}>
        {rates.map((r) => (
          <View key={r.label} accessible accessibilityLabel={`${r.value} ${r.label}`} style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: color.ink, fontVariant: ['tabular-nums'] }}>{r.value}</Text>
            <Text numberOfLines={1} style={[text.meta, { lineHeight: 16 }]}>{r.label}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

const ASK_ICON = { posts: 'videocam', views: 'trending_up', start: 'schedule', age: 'badge' } as const;

/** What the job asks: the company's own lines first, then the numbers. */
export function Requirements({
  requirements,
  terms,
  startDays,
  minAge,
  platforms,
  spots,
  accent,
  onExamples,
  style,
}: {
  requirements: string | null;
  terms: CampaignTerms;
  startDays: number;
  minAge: number;
  platforms: string[];
  /** "12 spots left", beside the first post line. */
  spots?: string | null;
  accent: string;
  /** Opens the example posts; the pill is left out without it. */
  onExamples?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const own = requirementLines(requirements);
  const asks = campaignAsks({ ...terms, start_days: startDays, min_age: minAge });
  return (
    <Card style={style}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32, marginBottom: 8 }}>
        <Text style={text.card}>Requirements</Text>
        {onExamples ? (
          <Press onPress={onExamples} accessibilityRole="button" accessibilityLabel="Example posts" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 32, paddingLeft: 10, paddingRight: 6, borderRadius: radius.pill, backgroundColor: color.grey1 }}>
            <Icon name="play_circle" size={16} color={accent} />
            <Text style={{ fontSize: 14, fontWeight: '700', color: color.ink }}>Examples</Text>
            <Icon name="chevron_right" size={18} color={color.grey3} />
          </Press>
        ) : null}
      </View>
      {own.map((line) => (
        <Ask key={line} icon="check_circle" tint={accent} label={line} lines={2} />
      ))}
      {asks.map((a) => (
        <Ask
          key={a.key}
          icon={ASK_ICON[a.key]}
          tint={accent}
          label={a.label}
          right={
            a.key === 'posts' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {platforms.includes('tiktok') ? <TikTokMark size={17} color={color.ink} /> : null}
                {platforms.includes('instagram') ? <InstagramMark size={16} color={color.ink} /> : null}
              </View>
            ) : a.key === 'start' && spots ? (
              <Text style={[text.meta, { fontWeight: '600', fontVariant: ['tabular-nums'] }]}>{spots}</Text>
            ) : null
          }
        />
      ))}
    </Card>
  );
}

/** One line of the rundown: an icon in the company's colour and a few words. */
function Ask({ icon, tint, label, lines = 1, right }: { icon: IconName; tint: string; label: string; lines?: number; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5 }}>
      <Icon name={icon} size={20} color={tint} />
      <Text numberOfLines={lines} style={{ flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '500', color: color.ink, fontVariant: ['tabular-nums'] }}>{label}</Text>
      {right}
    </View>
  );
}

/** Up to three of the company's outlines as posts: the title where the text sits on a post, and what kind it is. Nothing with no outlines. */
export function ExamplePosts({ posts, brandColor }: { posts: ListingBrief[]; brandColor: string | null }) {
  if (posts.length === 0) return null;
  const bg = coverColor(brandColor);
  const ink = isLightColor(bg) ? color.ink : color.white;
  const shown = posts.slice(0, 3);
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 10, paddingBottom: 4 }}>
      {shown.map((p, i) => {
        const slides = p.type === 'Slideshow';
        return (
          <View key={`${i}-${p.title}`} accessible accessibilityLabel={`${slides ? 'Slideshow' : 'Video'}, ${p.title}`} style={{ flex: 1, maxWidth: 150, aspectRatio: 9 / 16, borderRadius: 16, backgroundColor: bg, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' }}>
            <Text numberOfLines={6} style={{ fontSize: 15, lineHeight: 19, fontWeight: '800', letterSpacing: -0.2, color: ink, textAlign: 'center' }}>{p.title}</Text>
            <View style={{ position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingLeft: 7, paddingRight: 9, borderRadius: radius.pill, backgroundColor: color.white }}>
              <Icon name={slides ? 'photo_library' : 'videocam'} size={13} color={color.ink} />
              <Text allowFontScaling={false} style={{ fontSize: 12, fontWeight: '700', color: color.ink }}>{slides ? 'Slideshow' : 'Video'}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
