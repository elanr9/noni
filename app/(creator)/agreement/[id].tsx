import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { AgreementUpdateScreen } from '../../../components/creator/v2/agreement/AgreementUpdateScreen';
import { Button, Screen } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { signAgreementUpdate, useAgreementUpdates, type AgreementUpdate } from '../../../lib/agreement-updates';
import { useAuth } from '../../../lib/auth';
import { leaveCampaign } from '../../../lib/marketplace-api';
import { markAgreementShown } from '../../../lib/pending-agreement';
import { color, text } from '../../../theme/v2';

/** A company's new agreement, waiting on this creator: what changed, when it starts, and the line to sign on. */
export default function AgreementUpdateRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile, refreshCompanies, refreshProfile } = useAuth();
  const meId = profile?.id ?? null;
  const load = useAgreementUpdates((s) => s.load);
  const drop = useAgreementUpdates((s) => s.drop);
  // Held here so the signed page still has the agreement after it leaves the waiting list.
  const [update, setUpdate] = useState<AgreementUpdate | null | undefined>(undefined);

  useEffect(() => {
    if (!meId || !id) return;
    let live = true;
    void load(meId).then((rows) => {
      if (!live) return;
      const found = rows.find((r) => r.id === id);
      if (found) {
        markAgreementShown(found.id);
        setUpdate(found);
        return;
      }
      // A push for an agreement a newer one replaced: the newest one from any company still waiting opens instead.
      const next = rows[0];
      if (next) router.replace(`/(creator)/agreement/${next.id}` as never);
      else setUpdate(null);
    });
    return () => {
      live = false;
    };
  }, [meId, id, load, router]);

  const home = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/(creator)/(tabs)');
  }, [router]);

  if (update === undefined) {
    return (
      <Screen back>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={color.grey4} />
        </View>
      </Screen>
    );
  }
  if (update === null) {
    return (
      <Screen back>
        <View style={{ alignItems: 'center', paddingTop: 80, gap: 16 }}>
          <Text style={[text.card, { textAlign: 'center' }]}>Nothing to sign</Text>
          <Button pill label="Back" onPress={home} />
        </View>
      </Screen>
    );
  }

  return (
    <AgreementUpdateScreen
      update={update}
      defaultName={update.legal_name || (profile?.full_name?.trim() ?? '')}
      onBack={home}
      onDone={home}
      onSign={async (name, signature) => {
        const result = await signAgreementUpdate(update.id, name, signature);
        drop(update.id);
        return result;
      }}
      onLeave={async () => {
        await leaveCampaign(update.company_id);
        drop(update.id);
        await Promise.all([refreshCompanies(), refreshProfile()]).catch(() => undefined);
        toast.show(`You left ${update.company_name}`);
        router.replace('/(creator)/(tabs)');
      }}
    />
  );
}
