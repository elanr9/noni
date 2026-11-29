import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CompanyMark } from '../../components/shared/CompanyMark';
import { Icon } from '../../components/v2';
import { toast } from '../../components/v2/Toast';
import { useAuth } from '../../lib/auth';
import { clearOnboardingAnswers, completeOnboarding } from '../../lib/onboarding';
import { color, motion, radius, space, text } from '../../theme/v2';
import { PrimaryButton } from './_shell';

/** Finish: onboarding completes and Home opens on the setup list for the campaign. */
export default function DoneScreen() {
  const insets = useSafeAreaInsets();
  const { session, profile, activeCompany, refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const companyId = profile?.active_company_id ?? null;

  const finish = async () => {
    if (!session) return;
    setBusy(true);
    try {
      await completeOnboarding(session.user.id);
      await clearOnboardingAnswers();
      await refreshProfile();
      router.replace('/(creator)/(tabs)');
    } catch (e) {
      setBusy(false);
      toast.error(e instanceof Error && e.message ? `Could not finish. ${e.message}` : 'Could not finish. Try again.', {
        label: 'Retry',
        onPress: () => void finish(),
      });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: insets.top, paddingHorizontal: space.screen, paddingBottom: Math.max(insets.bottom, space[6]) }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[4] }}>
        <Animated.View entering={FadeIn.duration(180)}>
          {companyId && activeCompany ? (
            <CompanyMark companyId={companyId} name={activeCompany.name} logoPath={activeCompany.logoPath} size={88} />
          ) : (
            <View style={{ width: 88, height: 88, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="rocket_launch" size={40} color={color.blue} />
            </View>
          )}
        </Animated.View>
        <Animated.View entering={FadeInDown.duration(motion.tabIn).easing(motion.tabEase)}>
          <Text style={[text.title, { textAlign: 'center' }]}>{"You're in"}</Text>
        </Animated.View>
      </View>
      <PrimaryButton label={busy ? 'Opening Noni' : 'Get set up'} busy={busy} onPress={() => void finish()} />
    </View>
  );
}
