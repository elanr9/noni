// What Create shows before setup is done: how far along the creator is and
// the way back to Home, where what is left is listed, so the raised button never does nothing.
import { useState } from 'react';
import { Text, View } from 'react-native';

import type { SetupState } from '../../../lib/setup';
import { color, motion, num, text } from '../../../theme/v2';
import { Button, Sheet } from '../../v2';
import { postingSteps } from './setup/SetupChecklist';

export function SetupGateSheet({ state, onClose, onOpen }: { state: SetupState; onClose: () => void; onOpen: () => void }) {
  const [open, setOpen] = useState(true);
  const leave = (after: () => void) => {
    setOpen(false);
    setTimeout(after, motion.sheet);
  };
  const steps = postingSteps(state);
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done);
  return (
    <Sheet open={open} onClose={() => leave(onClose)} title="Finish setup first" footer={<Button label={next?.waiting ? 'See setup' : 'Continue setup'} onPress={() => leave(onOpen)} />}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
        <Text style={num.lg}>{`${done} of ${steps.length}`}</Text>
        {next ? <Text numberOfLines={1} style={[text.body, { color: color.grey4, flexShrink: 1 }]}>{next.waiting ? `${next.title} is in review` : `Next: ${next.title}`}</Text> : null}
      </View>
    </Sheet>
  );
}
