// Giving Noni a video link: one Paste button, and under it a field for anyone
// who would rather type. On an iPhone the button is the system's own paste
// control, so the link comes over on that one tap and iOS never asks "Allow
// paste?". Noni never reads the clipboard unless Paste is pressed.
import * as Clipboard from 'expo-clipboard';
import { Platform, View } from 'react-native';

import { color } from '../../../../theme/v2';
import { Button } from '../../../v2';
import { Field } from '../flow/kit';

const SYSTEM_PASTE = Platform.OS === 'ios' && Clipboard.isPasteButtonAvailable;

export function VideoLinkField({ value, onChange, onPaste, onSubmit }: { value: string; onChange: (v: string) => void; /** What Paste brought over; empty when nothing was copied. */ onPaste: (text: string) => void; onSubmit: () => void }) {
  const read = async () => {
    try {
      onPaste((await Clipboard.getStringAsync()).trim());
    } catch {
      onPaste('');
    }
  };
  return (
    <View style={{ gap: 10 }}>
      {SYSTEM_PASTE ? (
        <Clipboard.ClipboardPasteButton
          accessibilityLabel="Paste link"
          acceptedContentTypes={['plain-text', 'url']}
          backgroundColor={color.blue}
          foregroundColor={color.white}
          cornerStyle="capsule"
          displayMode="iconAndLabel"
          onPress={(data) => onPaste(data.type === 'text' ? data.text.trim() : '')}
          style={{ alignSelf: 'stretch', height: 56 }}
        />
      ) : (
        <View style={{ flexDirection: 'row' }}>
          <Button label="Paste" onPress={() => void read()} />
        </View>
      )}
      <Field value={value} onChange={onChange} placeholder="Or type the link" accessibilityLabel="Video link" autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="done" onSubmitEditing={onSubmit} />
    </View>
  );
}
