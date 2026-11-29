import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect, Stack, usePathname } from 'expo-router';

import {
  profileCanCreate,
  profileIsCampaignManager,
  profileIsPlatformAdmin,
} from '../../lib/active-mode';
import { useAuth } from '../../lib/auth';
import { CreatorQueueProvider } from '../../lib/creator-queue';
import { usePendingAgreement } from '../../lib/pending-agreement';
import { trackPresence } from '../../lib/presence';
import { isSetupCompleteFlag, profileConfirmed, useSetupState } from '../../lib/setup';
import { starterUnlocked, useStarter } from '../../lib/starter';
import { color, motion, screenTransition } from '../../theme/v2';

/**
 * Routes a creator may use before setup is complete. Everything else
 * redirects to Home, which shows the checklist until setup is done.
 * Setup routes themselves, chat, and profile stay reachable so the gate
 * can never loop. Create stays reachable so its sheet can say what is left
 * to finish instead of the button doing nothing.
 */
const SETUP_EXEMPT = [
  '/setup',
  '/account-setup',
  '/settings',
  '/chat',
  '/messages',
  '/channel',
  '/profile',
  '/posts',
  '/shared-post',
  '/earnings',
  '/payouts',
  '/create',
  '/assignment',
  // The marketplace belongs to the person, not to one company's setup.
  '/market',
  // Legal details and the agreement are steps of setup itself.
  '/legal',
];

function isSetupExempt(pathname: string): boolean {
  // Creator Home tab is `/` inside this stack.
  if (pathname === '/' || pathname === '/index') return true;
  return SETUP_EXEMPT.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * What a new creator can open before their profile and legal details are in:
 * Home (the setup list), the two steps themselves, their own profile and
 * settings. Campaigns, messages and earnings wait until both are done.
 */
const STARTER_OPEN = ['/legal', '/market/profile', '/profile', '/settings'];

function isStarterOpen(pathname: string): boolean {
  if (pathname === '/' || pathname === '/index') return true;
  return STARTER_OPEN.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function LoadingScreen() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: color.bg }}>
      <ActivityIndicator color={color.grey4} />
    </View>
  );
}

export default function CreatorLayout() {
  const { session, profile, loading, activeMode } = useAuth();
  const pathname = usePathname();

  const inCreatorMode =
    !!profile &&
    profile.onboarded === true &&
    profileCanCreate(profile) &&
    (!profileIsPlatformAdmin(profile) || activeMode === 'creator');
  const setupFlagged =
    inCreatorMode &&
    isSetupCompleteFlag(profile.onboarding_answers, profile.active_company_id);
  const setup = useSetupState(inCreatorMode && !setupFlagged ? profile : null);

  // Managers see a green dot on the creator's inbox row while the app is open.
  const presenceCompanyId = inCreatorMode ? profile.active_company_id : null;
  const presenceProfileId = inCreatorMode ? profile.id : null;
  useEffect(() => {
    if (presenceCompanyId === null || presenceProfileId === null) return;
    return trackPresence(presenceCompanyId, presenceProfileId);
  }, [presenceCompanyId, presenceProfileId]);

  // A creator with no campaign yet: what they still owe before the app opens up.
  const starterId = inCreatorMode && !profile.active_company_id ? profile.id : null;
  const confirmed = inCreatorMode ? profileConfirmed(profile.onboarding_answers) : false;
  const starterKnown = useStarter((s) => s.meId === starterId && s.starter !== null);
  const starterOpen = useStarter((s) => s.meId === starterId && starterUnlocked(s.starter));
  const loadStarter = useStarter((s) => s.load);
  useEffect(() => {
    if (starterId !== null) void loadStarter(starterId, confirmed);
  }, [starterId, confirmed, loadStarter]);

  // A company said yes: the agreement to sign opens first.
  usePendingAgreement(inCreatorMode ? profile.id : null);

  if (loading) return <LoadingScreen />;
  if (!session) return <Redirect href="/(auth)/login" />;
  // The platform admin runs this surface only in creator mode.
  if (profile && profileIsPlatformAdmin(profile) && activeMode !== 'creator') {
    return (
      <Redirect
        href={activeMode === 'admin' ? '/(admin)/(tabs)/analytics' : '/platform-admin'}
      />
    );
  }
  if (!profile || !profile.onboarded) {
    return <Redirect href="/(onboarding)" />;
  }
  if (!inCreatorMode) {
    if (profileIsPlatformAdmin(profile)) {
      return <Redirect href="/platform-admin" />;
    }
    if (profileIsCampaignManager(profile)) {
      return <Redirect href="/(admin)/(tabs)/analytics" />;
    }
    return <Redirect href="/(auth)/login" />;
  }

  // Nothing but setup opens for a new creator until the profile and legal details are in.
  if (starterId !== null && !starterOpen && !isStarterOpen(pathname)) {
    return starterKnown ? <Redirect href="/(creator)/(tabs)" /> : <LoadingScreen />;
  }

  const exempt = isSetupExempt(pathname);
  if (!setupFlagged && !exempt) {
    if (setup.state === null) return <LoadingScreen />;
    if (!setup.state.complete) return <Redirect href="/(creator)/(tabs)" />;
  }

  return (
    <CreatorQueueProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            headerBackButtonDisplayMode: 'minimal',
            contentStyle: { backgroundColor: color.bg },
            animation: screenTransition.push,
            animationDuration: motion.push,
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="create" options={{ presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } }} />
          <Stack.Screen name="briefs" />
          <Stack.Screen name="market/[id]" />
          <Stack.Screen name="market/profile" />
          <Stack.Screen name="resume/[id]" options={{ presentation: 'transparentModal', animation: 'fade', animationDuration: motion.press * 2, contentStyle: { backgroundColor: 'transparent' } }} />
          <Stack.Screen name="assignment/[id]" />
          <Stack.Screen name="outline/[id]" />
          <Stack.Screen name="capture" options={{ presentation: 'fullScreenModal', animation: screenTransition.modal, animationDuration: motion.push }} />
          <Stack.Screen name="edit/[id]" options={{ presentation: 'fullScreenModal', animation: screenTransition.modal, animationDuration: motion.push }} />
          <Stack.Screen name="slides/[id]" options={{ presentation: 'fullScreenModal', animation: screenTransition.modal, animationDuration: motion.push }} />
          <Stack.Screen name="payouts" options={{ headerShown: false }} />
          <Stack.Screen name="legal" options={{ headerShown: false }} />
          <Stack.Screen name="chat" options={{ headerShown: false }} />
          <Stack.Screen name="channel/[chatId]" options={{ headerShown: false }} />
          <Stack.Screen name="account-setup" options={{ headerShown: false }} />
          <Stack.Screen name="settings" options={{ headerShown: false }} />
          <Stack.Screen name="profile" options={{ headerShown: false }} />
          <Stack.Screen name="setup/index" />
          <Stack.Screen name="setup/connect" options={{ headerShown: false }} />
          <Stack.Screen name="setup/warmup" options={{ headerShown: false }} />
          <Stack.Screen name="posts/[id]" />
        </Stack>
    </CreatorQueueProvider>
  );
}
