import { ScrollView, Text, TextInput } from 'react-native';

import { color, radius, shadow } from '../../../../theme/v2';
import { TitleInput } from './TitleInput';

export type OutlineFields = { title: string; notes: string };

export interface OutlineFormProps {
  st: OutlineFields;
  set: (patch: Partial<OutlineFields>) => void;
  editingExisting?: boolean;
}

const FIELD = { backgroundColor: color.card, borderRadius: radius.card, ...shadow.card } as const;

/** Outline compose: a title and notes, written by the manager. Fill in with AI is for guided posts only. */
export function OutlineForm({ st, set, editingExisting }: OutlineFormProps) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 12 }}>
      {editingExisting ? null : <Text style={{ textAlign: 'center', fontSize: 17, lineHeight: 22, fontWeight: '700', color: color.grey4 }}>Outline</Text>}
      <TitleInput value={st.title} onChange={(t) => set({ title: t })} placeholder="Title" />
      <TextInput
        multiline
        value={st.notes}
        onChangeText={(t) => set({ notes: t })}
        placeholder="Notes"
        placeholderTextColor={color.grey3}
        textAlignVertical="top"
        style={[FIELD, { minHeight: 96, paddingVertical: 15, paddingHorizontal: 16, fontSize: 16, lineHeight: 22, color: color.ink }]}
      />
    </ScrollView>
  );
}
