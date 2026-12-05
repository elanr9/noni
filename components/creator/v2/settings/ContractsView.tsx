// Contracts (Settings): every agreement the creator signed, for any campaign,
// newest first. A row opens the signed text. The page never scrolls: more rows
// than fit become pages to swipe.
// Takes its data as props so the dev preview renders it with no session.
import { useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { MyContract } from '../../../../lib/contracts-api';
import { color, radius, shadow, space, text } from '../../../../theme/v2';
import { ContractText } from '../../../marketplace/parts';
import { CompanyMark } from '../../../shared/CompanyMark';
import { Button, Chip, Icon, Press, Screen, Sheet, Skeleton } from '../../../v2';
import { LoadError } from '../LoadError';

export interface ContractsViewProps {
  /** null while it loads. */
  contracts: MyContract[] | null;
  /** Logos of the companies the creator is in now, by company id. */
  logos: Record<string, string | null>;
  failed?: boolean;
  onRetry?: () => void;
  onBack?: () => void;
  /** Dev preview: the contract it opens with. */
  startOpen?: string | null;
}

const ROW_H = 72;
const DOTS_H = 28;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 2, 2026" */
function signedDay(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function ContractsView({ contracts, logos, failed = false, onRetry, onBack, startOpen = null }: ContractsViewProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [areaH, setAreaH] = useState(0);
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(startOpen);

  const list = contracts ?? [];
  // As many whole rows as the screen holds; the rest are further pages.
  const fits = Math.max(1, Math.floor(areaH / ROW_H));
  const perPage = list.length > fits ? Math.max(1, Math.floor((areaH - DOTS_H) / ROW_H)) : fits;
  const pages: MyContract[][] = [];
  for (let i = 0; i < list.length; i += perPage) pages.push(list.slice(i, i + perPage));
  const opened = list.find((c) => c.id === openId);

  const rows = (items: MyContract[]) => (
    <View style={{ borderRadius: radius.card, backgroundColor: color.card, overflow: 'hidden', ...shadow.card }}>
      {items.map((c, i) => {
        const name = c.company_name?.trim() || c.campaign_title?.trim() || 'Campaign';
        return (
          <Press
            key={c.id}
            accessibilityRole="button"
            accessibilityLabel={`${name}, signed ${signedDay(c.signed_at)}`}
            onPress={() => setOpenId(c.id)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: ROW_H, paddingHorizontal: 16, borderBottomWidth: i === items.length - 1 ? 0 : 1, borderBottomColor: color.grey1 }}
          >
            <CompanyMark companyId={c.company_id} name={name} logoPath={logos[c.company_id] ?? null} size={36} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={[text.row, { fontWeight: '700' }]}>
                {name}
              </Text>
              <Text numberOfLines={1} style={[text.meta, { marginTop: 1 }]}>
                {`Signed ${signedDay(c.signed_at)}`}
              </Text>
            </View>
            {c.ended_at ? <Chip small tone="grey" label="Ended" style={{ alignSelf: 'center' }} /> : null}
            <Icon name="chevron_right" size={22} color={color.grey3} />
          </Press>
        );
      })}
    </View>
  );

  return (
    <>
      <Screen back={onBack ?? true} title="Contracts">
        <View style={{ flex: 1, paddingTop: space[2], paddingBottom: insets.bottom + space[2] }} onLayout={(e) => setAreaH(e.nativeEvent.layout.height - space[2] - insets.bottom - space[2])}>
          {contracts === null && failed ? (
            <View style={{ paddingHorizontal: space[4] }}>
              <LoadError title="Could not load your contracts" onRetry={() => onRetry?.()} />
            </View>
          ) : contracts === null ? (
            <View style={{ paddingHorizontal: space[4] }}>
              <Skeleton h={ROW_H * 2} />
            </View>
          ) : list.length === 0 ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: space[6] }}>
              <View style={{ width: 64, height: 64, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="notes" size={30} color={color.blueDeep} />
              </View>
              <Text style={[text.card, { textAlign: 'center' }]}>No contracts yet</Text>
            </View>
          ) : areaH === 0 ? null : pages.length === 1 ? (
            <Animated.View entering={FadeIn.duration(220)} style={{ paddingHorizontal: space[4] }}>
              {rows(pages[0])}
            </Animated.View>
          ) : (
            <Animated.View entering={FadeIn.duration(220)} style={{ flex: 1 }}>
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={{ flex: 1 }} onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))} scrollEventThrottle={16}>
                {pages.map((items, i) => (
                  <View key={i} style={{ width, paddingHorizontal: space[4] }}>
                    {rows(items)}
                  </View>
                ))}
              </ScrollView>
              <View accessibilityLabel={`Page ${page + 1} of ${pages.length}`} style={{ height: DOTS_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                {pages.map((_, i) => (
                  <View key={i} style={{ width: 7, height: 7, borderRadius: radius.pill, backgroundColor: i === page ? color.ink : color.grey2 }} />
                ))}
              </View>
            </Animated.View>
          )}
        </View>
      </Screen>

      <Sheet open={!!opened} onClose={() => setOpenId(null)} title={opened?.contract_title?.trim() || 'Agreement'} footer={<Button variant="quiet" label="Close" onPress={() => setOpenId(null)} />}>
        {opened ? (
          <>
            <Text style={[text.meta, { marginBottom: 16 }]}>{[opened.signed_name?.trim() ? `Signed by ${opened.signed_name.trim()}` : 'Signed', signedDay(opened.signed_at)].filter(Boolean).join(', ')}</Text>
            <ContractText body={opened.contract_body ?? ''} />
          </>
        ) : null}
      </Sheet>
    </>
  );
}
