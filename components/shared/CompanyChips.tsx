// Creator side: the campaign bar. Every company the person creates for as a logo
// chip, one picked at a time, and the whole creator side shows that company only.
// A red dot marks a company with something waiting; those come first.
import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useCampaignAttention } from '../../lib/campaign-attention';
import { useCompany } from '../../lib/company-context';
import { personReady, type SetupState } from '../../lib/setup';
import { color, radius } from '../../theme/v2';
import { Press } from '../v2/Press';
import { CompanyMark } from './CompanyMark';
import { WAIT_RED } from './WaitBadge';

/** A setup step the creator can act on now. One in review waits on someone else. */
function setupOpen(state: SetupState | undefined): boolean {
  if (!state) return false;
  if (!personReady(state)) return true;
  if (state.full && state.agreement !== null && state.agreement !== 'done') return true;
  if (state.made !== 'done' || state.warmed !== 'done') return true;
  return state.warmup !== 'done' && state.warmup !== 'in_review';
}

/** Company ids with a to do, an unread message or an unread notification. */
export function useCampaignDots(): Record<string, boolean> {
  const { creatorCompanies, statusFor, notifications } = useCompany();
  const dm = useCampaignAttention((s) => s.dm);
  const setup = useCampaignAttention((s) => s.setup);
  const dots: Record<string, boolean> = {};
  for (const c of creatorCompanies) {
    const id = c.companyId;
    dots[id] =
      (statusFor(id, 'creator')?.waiting ?? 0) > 0 ||
      (dm[id] ?? 0) > 0 ||
      setupOpen(setup[id]) ||
      notifications.some((n) => n.companyId === id && n.readAt === null);
  }
  return dots;
}

export function CompanyChips({ style }: { style?: StyleProp<ViewStyle> }) {
  const { creatorCompanies, creatorFilter, setCreatorFilter } = useCompany();
  const dots = useCampaignDots();
  if (creatorCompanies.length === 0) return null;
  // Waiting first, nothing to do on the right; the order inside each half never moves.
  const ordered = [...creatorCompanies.filter((c) => dots[c.companyId]), ...creatorCompanies.filter((c) => !dots[c.companyId])];
  return (
    <View style={style}>
      {/* The dot hangs over the chip's corner, so the row keeps room for it. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: -4 }} contentContainerStyle={{ gap: 8, paddingVertical: 4, paddingRight: 4 }}>
        {ordered.map((c) => (
          <Chip
            key={c.companyId}
            on={creatorFilter === c.companyId}
            dot={dots[c.companyId] === true}
            label={c.name}
            onPress={() => setCreatorFilter(c.companyId)}
            mark={<CompanyMark companyId={c.companyId} name={c.name} logoPath={c.logoPath} size={22} />}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function Chip({ on, label, mark, dot = false, onPress }: { on: boolean; label: string; mark?: ReactNode; dot?: boolean; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={dot ? `${label}, something waiting` : label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 36,
        paddingLeft: mark ? 7 : 14,
        paddingRight: 14,
        borderRadius: radius.pill,
        backgroundColor: on ? color.ink : color.card,
        borderWidth: 1,
        borderColor: on ? color.ink : color.grey2,
      }}
    >
      {mark}
      <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: on ? color.white : color.ink, maxWidth: 140 }}>
        {label}
      </Text>
      {dot ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: -3, right: -1, width: 11, height: 11, borderRadius: radius.pill, backgroundColor: WAIT_RED, boxShadow: `0 0 0 2px ${color.bg}` }} />
      ) : null}
    </Press>
  );
}

/** Companies the person manages (company admin or campaign manager), in a fixed order. */
export function useManagerCompanies() {
  const { companies } = useCompany();
  return useMemo(
    () => companies.filter((c) => c.role !== 'creator').sort((a, b) => a.name.localeCompare(b.name)),
    [companies],
  );
}

/** Manager side: the same bar, one chip per company the person manages. Hidden with one company. */
export function ManagerCompanyChips({ style }: { style?: StyleProp<ViewStyle> }) {
  const { active, statusFor, switchToSide } = useCompany();
  const managed = useManagerCompanies();
  const activeId = active?.companyId ?? null;
  // The bar answers at once; the server follows. A switch that fails falls back to the company the app is on.
  const [picked, setPicked] = useState<string | null>(null);
  if (managed.length < 2) return null;
  const shown = picked ?? activeId;
  return (
    <View style={style}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: -4 }} contentContainerStyle={{ gap: 8, paddingVertical: 4, paddingRight: 4 }}>
        {managed.map((c) => (
          <Chip
            key={c.companyId}
            on={shown === c.companyId}
            dot={c.companyId !== shown && (statusFor(c.companyId, 'admin')?.waiting ?? 0) > 0}
            label={c.name}
            onPress={() => {
              if (c.companyId === shown) return;
              setPicked(c.companyId);
              void switchToSide(c.companyId, 'admin')
                .catch((e) => console.error('manager company pick failed', e))
                .finally(() => setPicked(null));
            }}
            mark={<CompanyMark companyId={c.companyId} name={c.name} logoPath={c.logoPath} size={22} />}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/** Create: which company the new post is for. Picking one points the app at it. Hidden with one company. */
export function CompanyPicker({ style }: { style?: StyleProp<ViewStyle> }) {
  const { creatorCompanies, creatorFilter, setCreatorFilter } = useCompany();
  if (creatorCompanies.length < 2) return null;
  return (
    <View style={style}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
        {creatorCompanies.map((c) => (
          <Chip
            key={c.companyId}
            on={creatorFilter === c.companyId}
            label={c.name}
            onPress={() => setCreatorFilter(c.companyId)}
            mark={<CompanyMark companyId={c.companyId} name={c.name} logoPath={c.logoPath} size={22} />}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/** True when an item of `companyId` belongs to the company the creator side is on. */
export function inCreatorFilter(filter: string, companyId: string | null | undefined): boolean {
  return filter === 'all' || !companyId || companyId === filter;
}
