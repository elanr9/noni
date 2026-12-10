// Fake view flags on Review (migration 261). The server flags a post whose
// views look bought; here the manager sees who, opens the numbers, checks the
// post on its platform and marks the views real or fake.
import { useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { useReviewQueue } from '../../../../lib/admin-review-queue';
import { compactViews, flagLine, flagReason, flagSpan, resolveViewFlag, type ViewFlag } from '../../../../lib/view-flags';
import { color, radius, text } from '../../../../theme/v2';
import { Avatar, Button, Icon, Press, Sheet } from '../../../v2';
import { toast } from '../../../v2/Toast';

/** One row above the lanes per flagged post: who, and the spike. */
export function ViewFlagCard({ flag, photo, onPress }: { flag: ViewFlag; photo: string | null; onPress: () => void }) {
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={`${flag.creator_name}, views may be fake, ${flagLine(flag)}`}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 12, paddingRight: 10, borderRadius: radius.card, backgroundColor: color.pinkTint }}
    >
      <Avatar name={flag.creator_name} photo={photo} size={44} ring={false} tone="pink" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontWeight: '700', letterSpacing: -0.2, color: color.ink }}>
          {flag.creator_name}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 18, fontWeight: '600', color: color.pink }}>
          {flagLine(flag)}
        </Text>
      </View>
      <Text style={{ fontSize: 14, lineHeight: 18, fontWeight: '700', color: color.pink }}>Check views</Text>
      <Icon name="chevron_right" size={20} color={color.pink} />
    </Press>
  );
}

function Figure({ value, label, hot }: { value: string; label: string; hot?: boolean }) {
  return (
    <View style={{ flex: 1, minWidth: 0, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 14, backgroundColor: hot ? color.pinkTint : color.grey1 }}>
      <Text allowFontScaling={false} style={{ fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -1, fontVariant: ['tabular-nums'], color: hot ? color.pink : color.ink }}>
        {value}
      </Text>
      <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: color.grey4 }}>
        {label}
      </Text>
    </View>
  );
}

/** The flag opened: views against reactions, the post itself, and the call. */
export function ViewFlagSheet({ flag, photo, onClose }: { flag: ViewFlag | null; photo: string | null; onClose: () => void }) {
  const removeFlag = useReviewQueue((s) => s.removeFlag);
  const [busy, setBusy] = useState(false);
  // The sheet keeps the last flag on it while it slides away.
  const [shown, setShown] = useState<ViewFlag | null>(flag);
  if (flag && flag !== shown) setShown(flag);
  const f = flag ?? shown;

  const settle = async (status: 'real' | 'fake') => {
    if (!f || busy) return;
    setBusy(true);
    const restore = removeFlag(f.id);
    onClose();
    try {
      await resolveViewFlag(f.id, status);
      toast.success(status === 'real' ? 'Marked real' : 'Marked fake');
    } catch (e) {
      restore();
      toast.error(e instanceof Error ? e.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={flag !== null}
      onClose={onClose}
      title="Check views"
      footer={
        <>
          <Button label="Mark fake" variant="quiet" disabled={busy} onPress={() => void settle('fake')} />
          <Button label="Mark real" disabled={busy} onPress={() => void settle('real')} />
        </>
      }
    >
      {f ? (
        <View style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name={f.creator_name} photo={photo} size={48} ring={false} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={text.row}>
                {f.creator_name}
              </Text>
              {f.post_title ? (
                <Text numberOfLines={1} style={text.meta}>
                  {f.post_title}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Figure hot value={compactViews(f.gained)} label={`Views in ${flagSpan(f.window_hours)}`} />
            <Figure value={compactViews(f.engaged)} label="Likes, comments, shares" />
          </View>
          {f.reason === 'no_engagement' ? null : (
            <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.ink }}>{flagReason(f)}</Text>
          )}
          {f.post_url ? (
            <View style={{ flexDirection: 'row' }}>
              <Button label={f.platform === 'instagram' ? 'Open on Instagram' : f.platform === 'tiktok' ? 'Open on TikTok' : 'Open post'} icon="open_in_new" variant="secondary" onPress={() => void Linking.openURL(f.post_url as string).catch(() => undefined)} />
            </View>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}
