import { useLocalSearchParams } from 'expo-router';

import { ProfileView, type PhotoState, type ProfilePage } from '../../components/creator/v2/profile/ProfileView';
import type { CreatorResume } from '../../lib/marketplace';
import { useV2Data } from '../../lib/v2-posts';

const COMPANIES = [
  { id: 'fieldvision', name: 'FieldVision', logoPath: null },
  { id: 'lumen-00', name: 'Lumen', logoPath: null },
];

export const PREVIEW_RESUME: CreatorResume = {
  user_id: 'fab',
  tiktok: 'fabri.fv',
  instagram: 'fabri.plays',
  youtube: 'fabrifilm',
  tiktok_followers: 18400,
  instagram_followers: 6200,
  youtube_followers: null,
  experience: null,
  best_campaign: null,
  bio: null,
  niches: ['sports', 'fitness', 'tech'],
  portfolio: [{ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, { url: 'https://www.instagram.com/reel/C8abc123/' }],
  gender: 'male',
  birth_year: new Date().getFullYear() - 22,
  location: 'Austin',
  country: 'US',
  languages: ['english', 'spanish'],
  listed: true,
};

/** ?v=new (no company, nothing filled in), ?v=two (two companies), ?v=loading, ?page=about, ?photo=uploading|done. */
export default function Preview() {
  const { v, page, photo } = useLocalSearchParams<{ v?: string; page?: string; photo?: string }>();
  const posts = useV2Data((s) => s.posts);
  const mine = posts.filter((p) => p.creatorId === 'fab').map((p, i) => ({ ...p, companyId: COMPANIES[i % 3 === 0 ? 1 : 0].id }));
  const fresh = v === 'new';
  return (
    <ProfileView
      name={fresh ? 'Maya Chen' : 'Fabrizio Romano'}
      photo={null}
      photoState={(photo as PhotoState | undefined) ?? 'idle'}
      onPhoto={() => undefined}
      saveName={async () => undefined}
      onSettings={() => undefined}
      resume={v === 'loading' ? undefined : fresh ? null : v === 'half' ? { ...PREVIEW_RESUME, birth_year: null, youtube: null, portfolio: [], niches: [] } : PREVIEW_RESUME}
      posts={v === 'loading' ? null : fresh ? [] : mine}
      earnedCents={fresh ? 0 : 48000}
      companies={fresh ? [] : v === 'two' ? COMPANIES : COMPANIES.slice(0, 1)}
      onPost={() => undefined}
      onEdit={() => undefined}
      startPage={(page as ProfilePage | undefined) ?? 'posts'}
    />
  );
}
