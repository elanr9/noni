import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect, Stack, usePathname } from 'expo-router';

import {
  profileHasCreatorSide,
  profileIsCampaignManager,
  profileIsPlatformAdmin,
} from '../../lib/active-mode';
import { PhotoGate } from '../../components/shared/PhotoGate';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company-context';
import { destinationForProfile } from '../../lib/profile';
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
  // Settings rows and the thread with Noni open during setup too.
  '/accounts',
  '/contracts',
  '/noni-chat',
  '/chat',
  '/messages',
  '/channel',
  '/profile',
  '/posts',
  '/shared-post',
  '/earnings',
  '/payouts',
  '/bank',
  '/create',
  '/assignment',
  // The marketplace belongs to the person, not to one company's setup.
  '/market',
  // Legal details and the agreement are steps of setup itself.
  '/legal',
  // A company's new agreement is signed from anywhere.
  '/agreement',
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
  const { noCampaign } = useCompany();

  const inCreatorMode =
    !!profile &&
    profile.onboarded === true &&
    // The platform account is offered the creator side whether or not it creates anywhere yet
    // (modesForProfile), so it must open here too instead of bouncing back to the ops page.
    (profileIsPlatformAdmin(profile) ? activeMode === 'creator' : profileHasCreatorSide(profile));
  const setupFlagged =
    inCreatorMode &&
    isSetupCompleteFlag(profile.onboarding_answers, profile.active_company_id);
  const setup = useSetupState(inCreatorMode && !setupFlagged && !noCampaign ? profile : null);

  // Managers see a green dot on the creator's inbox row while the app is open.
  const presenceCompanyId = inCreatorMode ? profile.active_company_id : null;
  const presenceProfileId = inCreatorMode ? profile.id : null;
  useEffect(() => {
    if (presenceCompanyId === null || presenceProfileId === null) return;
    return trackPresence(presenceCompanyId, presenceProfileId);
  }, [presenceCompanyId, presenceProfileId]);

  // A creator with no campaign yet: what they still owe before the app opens up.
  const starterId = inCreatorMode && noCampaign ? profile.id : null;
  const confirmed = inCreatorMode ? profileConfirmed(profile.onboarding_answers) : false;
  const starterKnown = useStarter((s) => s.meId === starterId && s.starter !== null);
  const starterOpen = useStarter((s) => s.meId === starterId && starterUnlocked(s.starter));
  const loadStarter = useStarter((s) => s.load);
  useEffect(() => {
    if (starterId !== null) void loadStarter(starterId, confirmed);
  }, [starterId, confirmed, loadStarter]);

  // A company said yes: the agreement to sign opens first.
  // A first campaign celebrates on Home and leads to signing from there.
  usePendingAgreement(inCreatorMode && !noCampaign ? profile.id : null);

  if (loading) return <LoadingScreen />;
  if (!session) return <Redirect href="/(auth)/login" />;
  // The platform admin runs this surface only in creator mode.
  if (profile && profileIsPlatformAdmin(profile) && activeMode !== 'creator') {
    return (
      <Redirect
        href={activeMode === 'admin' && profile.active_company_id ? '/(admin)/(tabs)/analytics' : '/platform-admin'}
      />
    );
  }
  if (!profile || !profile.onboarded) {
    return <Redirect href={destinationForProfile(profile, true, activeMode)} />;
  }
  if (!inCreatorMode) {
    if (profileIsPlatformAdmin(profile)) {
      return <Redirect href="/platform-admin" />;
    }
    if (profileIsCampaignManager(profile)) {
      return <Redirect href={profile.active_company_id ? '/(admin)/(tabs)/analytics' : '/(auth)/invite-required'} />;
    }
    return <Redirect href="/(auth)/login" />;
  }

  // Nothing but setup opens for a new creator until the profile and legal details are in.
  if (starterId !== null && !starterOpen && !isStarterOpen(pathname)) {
    return starterKnown ? <Redirect href="/(creator)/(tabs)" /> : <LoadingScreen />;
  }

  const exempt = isSetupExempt(pathname);
  if (starterId === null && !setupFlagged && !exempt) {
    if (setup.state === null) return <LoadingScreen />;
    if (!setup.state.complete) return <Redirect href="/(creator)/(tabs)" />;
  }

  // Everyone has a profile photo: nothing opens until one is saved (owner 2026-12-08).
  if (!profile.avatar_path) return <PhotoGate />;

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
          <Stack.Screen name="agreement/[id]" />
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
          <Stack.Screen name="setup/accounts" options={{ headerShown: false }} />
          <Stack.Screen name="setup/submit" options={{ headerShown: false }} />
          <Stack.Screen name="posts/[id]" />
        </Stack>
    </CreatorQueueProvider>
  );
}
