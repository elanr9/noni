// A step just finished ("Profile complete!", "Your accounts are connected!"): the
// same blue celebration as every other done screen in the app, with one button.
import { useEffect } from 'react';
import { View } from 'react-native';

import { Celebration } from '../../../admin/v2/newbrief/Celebration';
import { tap } from '../../../v2';

export function DoneScreen({ title, label = 'Done', onDone }: { title: string; label?: string; onDone: () => void }) {
  useEffect(() => {
    tap();
  }, []);
  return (
    <View style={{ flex: 1 }}>
      <Celebration big title={title} sub="" action={{ label, onPress: onDone }} />
    </View>
  );
}
