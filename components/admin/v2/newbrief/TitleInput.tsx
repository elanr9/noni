import { TextInput, View } from 'react-native';

import { color, shadow } from '../../../../theme/v2';

export const FIELD = { backgroundColor: color.card, borderRadius: 16, ...shadow.card } as const;

export interface TitleInputProps {
  value: string;
  onChange: (t: string) => void;
  placeholder?: string;
  readOnly?: boolean;
}

/** Wrapping title field, 600 16. Return puts the keyboard away. */
export function TitleInput({ value, onChange, placeholder = 'Title', readOnly }: TitleInputProps) {
  return (
    <View style={[FIELD, { paddingHorizontal: 16, paddingVertical: 13 }]}>
      <TextInput
        value={value}
        editable={!readOnly}
        multiline
        blurOnSubmit
        returnKeyType="done"
        onChangeText={(t) => onChange(t.replace(/\n/g, ' '))}
        placeholder={placeholder}
        placeholderTextColor={color.grey3}
        autoCorrect
        style={{ fontSize: 16, lineHeight: 22, fontWeight: '600', color: color.ink, padding: 0, minHeight: 22 }}
      />
    </View>
  );
}
