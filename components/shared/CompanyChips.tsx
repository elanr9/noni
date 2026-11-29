// Creator side: every company the person creates for, as logo chips over the
// merged feed. All shows everything; a company narrows it. Hidden with one company.
import type { ReactNode } from 'react';
import { ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useCompany } from '../../lib/company-context';
import { color, radius } from '../../theme/v2';
import { Press } from '../v2/Press';
import { CompanyMark } from './CompanyMark';

export function CompanyChips({ style }: { style?: StyleProp<ViewStyle> }) {
  const { creatorCompanies, creatorFilter, setCreatorFilter } = useCompany();
  if (creatorCompanies.length < 2) return null;
  return (
    <View style={style}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
        <Chip on={creatorFilter === 'all'} label="All" onPress={() => setCreatorFilter('all')} />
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

function Chip({ on, label, mark, onPress }: { on: boolean; label: string; mark?: ReactNode; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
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
    </Press>
  );
}

/** Create: which company the new post is for. Picking one points the app at it. Hidden with one company. */
export function CompanyPicker({ style }: { style?: StyleProp<ViewStyle> }) {
  const { creatorCompanies, active, enterCompany } = useCompany();
  if (creatorCompanies.length < 2) return null;
  return (
    <View style={style}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 4 }}>
        {creatorCompanies.map((c) => (
          <Chip
            key={c.companyId}
            on={active?.companyId === c.companyId}
            label={c.name}
            onPress={() => void enterCompany(c.companyId)}
            mark={<CompanyMark companyId={c.companyId} name={c.name} logoPath={c.logoPath} size={22} />}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/** True when an item of `companyId` passes the creator filter. */
export function inCreatorFilter(filter: string, companyId: string | null | undefined): boolean {
  return filter === 'all' || !companyId || companyId === filter;
}
