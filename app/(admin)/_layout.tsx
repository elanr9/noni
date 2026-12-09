import { Redirect, Stack } from 'expo-router';

import { LoadingScreen } from '../../components/Screen';
import { PhotoGate } from '../../components/shared/PhotoGate';
import { useAuth } from '../../lib/auth';
import {
  profileHasCreatorSide,
  profileIsCampaignManager,
  profileIsPlatformAdmin,
} from '../../lib/active-mode';
import { destinationForProfile } from '../../lib/profile';
import { color } from '../../theme/tokens';
import { color as v2 } from '../../theme/v2';

export default function AdminLayout() {
  const { session, profile, loading, activeMode } = useAuth();

  const platformAdmin = !!profile && profileIsPlatformAdmin(profile);

  if (loading) return <LoadingScreen />;
  if (!session) return <Redirect href="/(auth)/login" />;
  // The platform admin runs this surface only in campaign manager mode.
  if (platformAdmin && activeMode !== 'admin') {
    return (
      <Redirect
        href={activeMode === 'creator' ? '/(creator)/(tabs)' : '/platform-admin'}
      />
    );
  }
  if (!profile || !profile.onboarded) {
    return <Redirect href={destinationForProfile(profile, true, activeMode)} />;
  }
  // The manager side never opens without a company: every screen here reads one.
  if (!profile.active_company_id) {
    return <Redirect href={destinationForProfile(profile, true, platformAdmin ? 'platform' : 'creator')} />;
  }
  // Pure campaign managers always stay here. Dual users leave only in creator
  // mode. Never bounce a non-dual campaign manager to creator (avoids
  // redirect loops / TestFlight hangs).
  if (!platformAdmin) {
    if (!profileIsCampaignManager(profile)) {
      return <Redirect href="/(creator)/(tabs)" />;
    }
    if (profileHasCreatorSide(profile) && activeMode === 'creator') {
      return <Redirect href="/(creator)/(tabs)" />;
    }
  }

  // Everyone has a profile photo: nothing opens until one is saved (owner 2026-12-08).
  if (!profile.avatar_path) return <PhotoGate />;

  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: color.offWhite },
        headerTintColor: color.ink,
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: color.offWhite },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      {/* Dev galleries; the screens themselves redirect in production builds. */}
      {__DEV__ ? <Stack.Screen name="v2-kit" options={{ headerShown: false }} /> : null}
      {__DEV__ ? <Stack.Screen name="kitchen-sink" options={{ headerShown: false }} /> : null}
      <Stack.Screen name="settings" options={{ headerShown: false, contentStyle: { backgroundColor: v2.bg } }} />
      <Stack.Screen name="new-brief" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom', animationDuration: 240 }} />
      <Stack.Screen name="import-brief" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom', animationDuration: 240 }} />
      <Stack.Screen name="reference-brief" options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'slide_from_bottom', animationDuration: 240 }} />
      <Stack.Screen name="brief-post/[id]" options={{ headerShown: false }} />
      <Stack.Screen name="review/[id]" options={{ title: 'Review' }} />
      <Stack.Screen name="review/applicant/[creatorId]" options={{ title: 'Application', headerShown: false, contentStyle: { backgroundColor: v2.bg } }} />
      <Stack.Screen name="creators" options={{ title: 'Creators', headerShown: false }} />
      <Stack.Screen name="market/listing" options={{ title: 'Your campaign', headerShown: false }} />
      <Stack.Screen name="creator/[id]" options={{ title: 'Creator', headerShown: false }} />
      <Stack.Screen name="chat/[creatorId]" options={{ title: 'Chat', headerShown: false }} />
      <Stack.Screen
        name="post-thread/[assignmentId]"
        options={{ title: 'Post', headerShown: false }}
      />
      <Stack.Screen
        name="account-approval/[accountId]"
        options={{ title: 'Account approval' }}
      />
      <Stack.Screen name="account-template" options={{ title: 'Account template' }} />
      <Stack.Screen name="reference-videos" options={{ title: 'Reference videos', headerShown: false, contentStyle: { backgroundColor: v2.bg } }} />
      <Stack.Screen name="messages/[chatId]" options={{ title: 'Chat', headerShown: false }} />
      <Stack.Screen name="noni-chat" options={{ title: 'Chat', headerShown: false }} />
      <Stack.Screen name="post/[id]" options={{ title: 'Post', headerShown: false }} />
      <Stack.Screen name="brief/kind" options={{ title: 'Kind of post', headerShown: false }} />
      <Stack.Screen name="brief/[id]" options={{ title: 'Brief', headerShown: false }} />
      <Stack.Screen name="ideas/[campaignId]" options={{ title: 'Ideas', headerShown: false }} />
    </Stack>
  );
}
