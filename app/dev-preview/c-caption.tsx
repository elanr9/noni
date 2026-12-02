import { useState } from 'react';
import { View } from 'react-native';

import { CaptionCard } from '../../components/creator/v2/CaptionCard';
import { SendSheet } from '../../components/creator/v2/record/SendSheet';
import { Button, Screen } from '../../components/v2';

const CAPTION = 'how to keep a fern alive when you always forget, Fern just tells me which one needs water #plantcare #fern #houseplants #planttok';

export default function Preview() {
  const [open, setOpen] = useState(true);
  const [name, setName] = useState('My fern rules');
  return (
    <Screen title="Caption">
      <View style={{ paddingHorizontal: 20 }}>
        <CaptionCard assignmentId="preview" companyId="preview" caption={CAPTION} editable={false} />
        <Button label="Send" onPress={() => setOpen(true)} />
      </View>
      <SendSheet
        open={open}
        onClose={() => setOpen(false)}
        nameable
        name={name}
        onName={setName}
        phase="idle"
        uploaded={0}
        total={0}
        failed={0}
        error={null}
        onSend={() => undefined}
        onRetryUploads={() => undefined}
        onStop={() => undefined}
        caption={<CaptionCard assignmentId="preview" companyId="preview" caption={CAPTION} editable />}
      />
    </Screen>
  );
}
