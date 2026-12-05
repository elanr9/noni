import { useLocalSearchParams } from 'expo-router';

import { ProfileView, type PhotoState, type ProfilePage } from '../../components/creator/v2/profile/ProfileView';
import type { EditTarget } from '../../components/creator/v2/profile/ProfileEditSheet';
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
  linkedin: 'fabrizio-romano',
  tiktok_followers: 18400,
  instagram_followers: 6200,
  youtube_followers: null,
  experience: null,
  best_campaign: null,
  bio: 'College soccer player. Fitness, study and campus content.',
  niches: ['sports', 'fitness', 'tech'],
  portfolio: [{ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, { url: 'https://www.instagram.com/reel/CuE2WNQs6vH/' }],
  gender: 'male',
  birth_year: new Date().getFullYear() - 22,
  location: 'Austin, Texas',
  country: 'US',
  languages: ['english', 'spanish'],
  listed: true,
};

/** ?v=fresh (filled in, nothing posted), ?v=brandnew (the same, and said they are brand new), ?v=new (no company, nothing filled in), ?v=half (one social, no bio), ?v=two (two companies), ?v=loading, ?page=posts, ?photo=uploading|done, ?edit=1, ?sheet=hometown|bio|languages|interests|account|video|instagram. */
export default function Preview() {
  const { v, page, photo, edit, sheet } = useLocalSearchParams<{ v?: string; page?: string; photo?: string; edit?: string; sheet?: string }>();
  const posts = useV2Data((s) => s.posts);
  const mine = posts.filter((p) => p.creatorId === 'fab').map((p, i) => ({ ...p, companyId: COMPANIES[i % 3 === 0 ? 1 : 0].id }));
  const fresh = v === 'new' || v === 'fresh' || v === 'brandnew';
  const shown = v === 'two' ? COMPANIES : COMPANIES.slice(0, 1);
  const experience = shown.map((c) => {
    const live = mine.filter((p) => p.companyId === c.id && p.state === 'Posted');
    return { ...c, posts: live.length, views: live.reduce((n, p) => n + p.views, 0), active: c.id === 'fieldvision' };
  });
  return (
    <ProfileView
      name={fresh ? 'Maya Chen' : 'Fabrizio Romano'}
      photo={null}
      photoState={(photo as PhotoState | undefined) ?? 'idle'}
      onPhoto={() => undefined}
      saveName={async () => undefined}
      onSettings={() => undefined}
      resume={v === 'loading' ? undefined : v === 'fresh' || v === 'brandnew' ? { ...PREVIEW_RESUME, tiktok: null, youtube: null, instagram_followers: null, portfolio: [], niches: ['fitness', 'food', 'sports', 'tech', 'travel'] } : fresh ? null : v === 'half' ? { ...PREVIEW_RESUME, bio: null, birth_year: null, tiktok: '@@fabri.fv', instagram: null, youtube: null, portfolio: [], niches: [] } : PREVIEW_RESUME}
      posts={v === 'loading' ? null : fresh ? [] : mine}
      companies={fresh ? [] : shown}
      experience={v === 'fresh' ? [{ id: 'inkbound', name: 'Inkbound', logoPath: null, posts: 0, views: null, active: true }] : fresh ? [] : v === 'many' ? [...experience, ...['Lumen', 'Northwind', 'Kite', 'Orbit'].map((name) => ({ id: name, name, logoPath: null, posts: 12, views: 4000, active: false }))] : experience}
      onPost={() => undefined}
      save={async () => undefined}
      startEditing={edit === '1'}
      startTarget={(sheet as EditTarget | undefined) ?? null}
      startPage={(page as ProfilePage | undefined) ?? 'profile'}
    />
  );
}
