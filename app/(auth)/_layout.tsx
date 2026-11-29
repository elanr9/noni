import { Redirect, Stack } from 'expo-router';

import { LoadingScreen } from '../../components/Screen';
import { useAuth } from '../../lib/auth';
import { destinationForProfile } from '../../lib/profile';
import { motion, screenTransition } from '../../theme/tokens';

export default function AuthLayout() {
  const { session, profile, loading, activeMode } = useAuth();

  if (loading) {
    return <LoadingScreen />;
  }

  if (session) {
    const dest = destinationForProfile(profile, true, activeMode);
    if (dest !== '/(auth)/login' && dest !== '/(auth)/invite-required' && dest !== '/(auth)/get-started') {
      return <Redirect href={dest} />;
    }
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: screenTransition.push,
        animationDuration: motion.base,
      }}
    >
      {/* No swipe back on the chat: the age track is dragged sideways from the screen's left edge, and that drag must never close the chat. The back arrow still leaves. */}
      <Stack.Screen name="get-started" options={{ gestureEnabled: false }} />
    </Stack>
  );
}
