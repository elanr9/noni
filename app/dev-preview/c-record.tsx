// Dev preview of the record screen and the send sheet, with no session.
// ?sheet=form, uploading, failed, saving or slow shows the send sheet in that
// state over a black screen; ?type=long opens a Long Text brief, ?type=guided a
// guided Talking Head and ?type=outline an outline; without any the camera
// opens in free mode.
import { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import { RecordScreen } from '../../components/creator/v2/record/RecordScreen';
import { SendSheet, type SendPhase } from '../../components/creator/v2/record/SendSheet';
import { toast } from '../../components/v2/Toast';
import { useLibStore } from '../../lib/brief-library-api';
import { longTextMaster } from '../../lib/long-text';
import { editor } from '../../theme/v2';

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default function Preview() {
  const params = useLocalSearchParams<{ sheet?: string; type?: string }>();
  const long = useLibStore((st) => st.briefs.find((b) => b.kind === 'Guided' && b.type === 'Long Text'));
  const guided = useLibStore((st) => st.briefs.find((b) => b.kind === 'Guided' && b.type === 'Talking Head'));
  const outline = useLibStore((st) => st.briefs.find((b) => b.kind === 'Outline'));
  const sheet = one(params.sheet);
  const [name, setName] = useState(sheet === 'form' ? '' : 'Subscriptions hook');
  if (sheet) {
    const phase: SendPhase = sheet === 'uploading' || sheet === 'failed' ? 'uploading' : sheet === 'saving' || sheet === 'slow' ? 'sending' : 'idle';
    return (
      <View style={{ flex: 1, backgroundColor: editor.black }}>
        <SendSheet
          open
          onClose={() => toast.show('Closed')}
          nameable
          name={name}
          onName={setName}
          phase={phase}
          uploaded={1}
          total={3}
          failed={sheet === 'failed' ? 1 : 0}
          error={sheet === 'error' ? 'Clip 2 is not on this phone. Delete it or record it again.' : null}
          onSend={() => toast.show('Send')}
          onRetryUploads={() => toast.show('Retry')}
          onStop={() => toast.show('Stopped')}
          slow={sheet === 'slow'}
        />
      </View>
    );
  }
  if (one(params.type) === 'long' && long) {
    return <RecordScreen mode="guided" brief={long} initialText={longTextMaster(long) || long.title} draftKey="dev-preview-long" onClose={() => toast.show('Close')} onNext={() => toast.show('Next')} onSubmit={async () => undefined} onSent={() => undefined} />;
  }
  const type = one(params.type);
  if (type === 'guided' && guided) {
    return <RecordScreen mode="guided" brief={guided} draftKey="dev-preview-guided" onClose={() => toast.show('Close')} onNext={() => toast.show('Next')} onSubmit={async () => undefined} onSent={() => undefined} />;
  }
  if (type === 'outline' && outline) {
    return <RecordScreen mode="outline" brief={outline} draftKey="dev-preview-outline" onClose={() => toast.show('Close')} onNext={() => toast.show('Next')} onSubmit={async () => undefined} onSent={() => undefined} />;
  }
  return (
    <RecordScreen
      mode="free"
      brief={null}
      draftKey="dev-preview"
      onPhotos={() => toast.show('Photos')}
      onClose={() => toast.show('Close')}
      onNext={() => toast.show('Next')}
      onSubmit={async () => undefined}
      onSent={() => undefined}
    />
  );
}
