// The creator's own profile, pushed from their photo on Home. Posts, views and
// campaigns cover every company they create for; a creator no company has taken
// on yet sees the same screen with no posts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useRouter } from 'expo-router';

import { ProfileView, type PhotoState, type ProfileExperience } from '../../components/creator/v2/profile/ProfileView';
import { tap } from '../../components/v2';
import { toast } from '../../components/v2/Toast';
import { useAuth } from '../../lib/auth';
import { useCompany } from '../../lib/company-context';
import { postTapHref } from '../../lib/creator-resume';
import { saveMyName, signedAvatarUrl, uploadMyAvatar } from '../../lib/creator-settings-api';
import type { CreatorCampaign, CreatorResume } from '../../lib/marketplace';
import { loadMyCampaigns, loadMyResume, saveMyResume } from '../../lib/marketplace-api';
import { useV2Data } from '../../lib/v2-posts';

export default function CreatorProfile() {
  const router = useRouter();
  const { profile, refreshProfile } = useAuth();
  const { creatorCompanies, enterCompany, setCreatorFilter } = useCompany();
  const meId = profile?.id ?? null;
  const companyId = profile?.active_company_id ?? null;

  const posts = useV2Data((s) => s.posts);
  const loaded = useV2Data((s) => s.loaded);
  const error = useV2Data((s) => s.error);
  const load = useV2Data((s) => s.load);

  const [resume, setResume] = useState<CreatorResume | null | undefined>(undefined);
  const [campaigns, setCampaigns] = useState<CreatorCampaign[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoState, setPhotoState] = useState<PhotoState>('idle');
  const [refreshing, setRefreshing] = useState(false);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (companyId) void load(companyId);
  }, [companyId, load]);

  const loadResume = useCallback(async () => {
    if (!meId) return;
    // The campaigns they are in or left; the profile still shows without them.
    void loadMyCampaigns()
      .then(setCampaigns)
      .catch(() => undefined);
    try {
      setResume(await loadMyResume(meId));
    } catch {
      setResume((cur) => cur ?? null);
    }
  }, [meId]);

  // Back from the editor: what they changed is on the profile.
  useFocusEffect(
    useCallback(() => {
      void loadResume();
    }, [loadResume]),
  );

  const avatarPath = profile?.avatar_path ?? null;
  useEffect(() => {
    let cancelled = false;
    void signedAvatarUrl(avatarPath).then((url) => {
      if (!cancelled && url) setPhoto(url);
    });
    return () => {
      cancelled = true;
    };
  }, [avatarPath]);

  useEffect(
    () => () => {
      if (doneTimer.current) clearTimeout(doneTimer.current);
    },
    [],
  );

  const changePhoto = async () => {
    if (!meId || photoState === 'uploading') return;
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.9 });
    } catch {
      toast.error('Could not open your photos. Check photo access in Settings.');
      return;
    }
    const asset = result.canceled ? undefined : result.assets[0];
    if (!asset) return;
    const before = photo;
    setPhoto(asset.uri);
    setPhotoState('uploading');
    try {
      const path = await uploadMyAvatar(companyId, meId, asset.uri);
      await refreshProfile();
      setPhoto((await signedAvatarUrl(path)) ?? asset.uri);
      setPhotoState('done');
      tap();
      if (doneTimer.current) clearTimeout(doneTimer.current);
      doneTimer.current = setTimeout(() => setPhotoState('idle'), 1600);
    } catch (e) {
      setPhoto(before);
      setPhotoState('idle');
      toast.error(e instanceof Error ? e.message : 'Could not update your photo. Try again.', { label: 'Retry', onPress: () => void changePhoto() });
    }
  };

  const mine = useMemo(() => (meId ? posts.filter((p) => p.creatorId === meId) : []), [posts, meId]);
  // Campaigns: every one they are in now, then the ones they left. Applied, declined and withdrawn are not campaigns they were on.
  const experience = useMemo<ProfileExperience[]>(() => {
    const viewsIn = new Map<string, number>();
    for (const p of mine) if (p.companyId && p.state === 'Posted') viewsIn.set(p.companyId, (viewsIn.get(p.companyId) ?? 0) + p.views);
    return campaigns
      .filter((c) => c.kind === 'active' || (c.kind === 'past' && c.application_status === 'left'))
      .map((c) => ({ id: c.company_id, name: c.company_name, logoPath: c.logo_path, posts: c.posted, views: viewsIn.get(c.company_id) ?? null, active: c.kind === 'active', opens: c.kind === 'active' || !!c.listing_id }))
      .sort((a, b) => Number(b.active) - Number(a.active) || b.posts - a.posts);
  }, [campaigns, mine]);
  const failed = !!companyId && loaded && !!error && posts.length === 0;

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([companyId ? load(companyId, true) : Promise.resolve(), loadResume()]);
    setRefreshing(false);
  };

  if (!profile) return null;

  return (
    <ProfileView
      name={profile.full_name?.trim() || null}
      photo={photo}
      photoState={photoState}
      onPhoto={() => void changePhoto()}
      saveName={async (next) => {
        await saveMyName(profile.id, next);
        await refreshProfile();
      }}
      onSettings={() => router.push('/(creator)/settings')}
      resume={resume}
      posts={!companyId ? [] : loaded ? mine : null}
      failed={failed}
      onRetry={() => void onRefresh()}
      companies={creatorCompanies.map((c) => ({ id: c.companyId, name: c.name, logoPath: c.logoPath }))}
      experience={experience}
      onCampaign={(e) => {
        const c = campaigns.find((x) => x.company_id === e.id);
        if (!c) return;
        tap();
        // A campaign they are in opens on its Home, picked in the bar; one they left opens its page.
        if (e.active) {
          setCreatorFilter(e.id);
          router.navigate('/(creator)/(tabs)');
        } else if (c.listing_id) router.push({ pathname: '/(creator)/market/[id]', params: { id: c.listing_id } });
      }}
      onPost={(p) => {
        const href = postTapHref(p);
        if (!href) return;
        void (async () => {
          try {
            if (p.companyId) await enterCompany(p.companyId);
            router.push(href);
          } catch {
            toast.error('Could not open that post. Try again.');
          }
        })();
      }}
      save={async (patch) => setResume(await saveMyResume(patch))}
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
    />
  );
}
