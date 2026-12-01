import { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { LegalSetupScreen } from '../../components/creator/v2/legal/LegalSetupScreen';
import { Button, Screen } from '../../components/v2';
import { useAuth } from '../../lib/auth';
import { attestLegal, loadLegal, loadLegalStatus, runIdentityCheck, type LegalDetails, type LegalStatus } from '../../lib/legal';
import { color } from '../../theme/v2';

/** Legal setup, done once: the contractor confirmation and the ID check. Needed to sign an agreement and to be paid. */
export default function CreatorLegal() {
  const router = useRouter();
  const { profile } = useAuth();
  const meId = profile?.id;
  const [loaded, setLoaded] = useState<{ details: LegalDetails | null; status: LegalStatus } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!meId) return;
    try {
      const [details, status] = await Promise.all([loadLegal(meId), loadLegalStatus()]);
      setLoaded({ details, status });
    } catch {
      setFailed(true);
    }
  }, [meId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(creator)/(tabs)'));

  if (!loaded) {
    return (
      <Screen back>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          {failed ? <Button pill variant="quiet" label="Retry" onPress={() => {
            setFailed(false);
            void load();
          }} /> : <ActivityIndicator color={color.grey4} />}
        </View>
      </Screen>
    );
  }

  const legalName = loaded.details ? `${loaded.details.firstName} ${loaded.details.lastName}`.trim() : '';

  return <LegalSetupScreen identityStatus={loaded.status.identityStatus} legalName={legalName} onAttest={attestLegal} onVerify={runIdentityCheck} onDone={leave} onBack={leave} />;
}
