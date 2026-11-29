// Picking languages by search: the ones picked sit on top as blue chips with
// a cross, a search field under them, and one row of matches to tap. Before
// anything is typed the row holds the languages asked for most. A language
// that is not on the list can be added as typed. Every part
// keeps its height while typing, so nothing jumps: the matches swipe sideways.
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';

import { customLanguageKey, languageLabel, searchLanguages } from '../../lib/marketplace';
import { color, radius } from '../../theme/v2';
import { Icon, Press } from '../v2';

const ROW_H = 40;

export interface LanguagePickerProps {
  /** Language keys picked so far. */
  value: string[];
  /** Adds the key, or removes it when it is already picked. */
  onToggle: (key: string) => void;
  max: number;
}

export function LanguagePicker({ value, onToggle, max }: LanguagePickerProps) {
  const [query, setQuery] = useState('');
  const full = value.length >= max;
  const matches = full ? [] : searchLanguages(query, value);
  // A language that is not on the list is added as typed, so no one is ever left without theirs.
  const custom = full ? null : customLanguageKey(query, value);
  return (
    <View style={{ gap: 10 }}>
      {value.length > 0 ? (
        <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          {value.map((key) => (
            <Press key={key} accessibilityRole="button" accessibilityLabel={`Remove ${languageLabel(key)}`} onPress={() => onToggle(key)} style={{ height: ROW_H, paddingLeft: 15, paddingRight: 10, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: color.blue }}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: color.white }}>{languageLabel(key)}</Text>
              <Icon name="close" size={16} weight={700} color={color.white} />
            </Press>
          ))}
        </ScrollView>
      ) : null}

      <View style={{ height: 48, paddingLeft: 14, paddingRight: 12, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: color.grey1, opacity: full ? 0.5 : 1 }}>
        <Icon name="search" size={20} color={color.grey4} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          editable={!full}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => {
            // Return picks the first match.
            const first = query.trim() ? (matches[0]?.key ?? custom) : null;
            if (first) {
              onToggle(first);
              setQuery('');
            }
          }}
          placeholder={full ? `${max} picked` : 'Search languages'}
          placeholderTextColor={color.grey3}
          style={{ flex: 1, fontSize: 16, color: color.ink, paddingVertical: 0 }}
        />
        {query ? (
          <Press accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setQuery('')} hitSlop={8}>
            <Icon name="close" size={18} color={color.grey4} />
          </Press>
        ) : null}
      </View>

      <View style={{ height: ROW_H, justifyContent: 'center' }}>
        {matches.length > 0 || custom ? (
          <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
            {matches.map((l) => (
              <Press
                key={l.key}
                accessibilityRole="button"
                accessibilityLabel={`Add ${l.label}`}
                onPress={() => {
                  onToggle(l.key);
                  setQuery('');
                }}
                style={{ height: ROW_H, paddingHorizontal: 15, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: color.grey1 }}
              >
                <Text style={{ fontSize: 15, fontWeight: '600', color: color.ink }}>{l.label}</Text>
              </Press>
            ))}
            {custom ? (
              <Press
                accessibilityRole="button"
                accessibilityLabel={`Add ${languageLabel(custom)}`}
                onPress={() => {
                  onToggle(custom);
                  setQuery('');
                }}
                style={{ height: ROW_H, paddingLeft: 11, paddingRight: 15, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: color.blueTint }}
              >
                <Icon name="add" size={18} weight={700} color={color.blueDeep} />
                <Text style={{ fontSize: 15, fontWeight: '600', color: color.blueDeep }}>{languageLabel(custom)}</Text>
              </Press>
            ) : null}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}
