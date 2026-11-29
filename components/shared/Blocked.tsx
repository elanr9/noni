// Blocked people and companies: loads the signed-in user's blocks, and the
// Settings sheet that lists them with Unblock.
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { useAuth } from '../../lib/auth';
import { unblock, useBlocks } from '../../lib/moderation';
import { text } from '../../theme/v2';
import { Button, Sheet } from '../v2';
import { toast } from '../v2/Toast';

/** Mount once under AuthProvider: keeps the block list in step with who is signed in. */
export function BlocksLoader() {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  useEffect(() => {
    if (userId) void useBlocks.getState().load(userId);
    else useBlocks.getState().reset();
  }, [userId]);
  return null;
}

export function BlockedSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const blocks = useBlocks((b) => b.blocks);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (id: string) => {
    setBusy(id);
    try {
      await unblock(id);
      toast.success('Unblocked');
      if (useBlocks.getState().blocks.length === 0) onClose();
    } catch {
      toast.error('Could not unblock. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Blocked">
      <View style={{ gap: 4 }}>
        {blocks.map((b) => (
          <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
            <Text numberOfLines={1} style={[text.row, { flex: 1 }]}>{b.label || (b.companyId ? 'Company' : 'Person')}</Text>
            <Button pill variant="quiet" label="Unblock" disabled={busy !== null} onPress={() => void run(b.id)} />
          </View>
        ))}
      </View>
    </Sheet>
  );
}
