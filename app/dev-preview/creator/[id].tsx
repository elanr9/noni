import { useLocalSearchParams, useRouter } from 'expo-router';

import { PREVIEW_CREATORS } from '../../../lib/marketplace-preview';
import { CreatorScreen } from '../../../components/admin/v2/creator/CreatorScreen';

const EXPERIENCE = [
  { id: 'fieldvision', name: 'FieldVision', logo_path: null, posts: 24, views: 612000, active: true },
  { id: 'lumen-00', name: 'Lumen', logo_path: null, posts: 7, views: 230000, active: false },
];

/** Dev only: one creator as a manager opens them. */
export default function CreatorPreview() {
  const { id, v } = useLocalSearchParams<{ id: string; v?: string }>();
  const router = useRouter();
  const base = PREVIEW_CREATORS[0];
  // ?v=leaving is someone who asked to leave. ?v=new is someone still setting up: one account, no videos, nothing made.
  const resume = v === 'new' ? { ...base, full_name: 'Elan Romo', age: 23, location: 'Weston, Florida', bio: 'I’m a former college soccer player who is passionate about languages, running, AI/tech, and tennis', languages: ['english', 'french', 'spanish'], niches: ['fitness', 'food', 'sports', 'tech', 'travel'], tiktok: null, instagram: 'elanromo', followers: null, portfolio: [], total_views: 0, posts_live: 0 } : base;
  const extras = v === 'new' ? { linkedin: null, x: null, experience: [] } : { linkedin: 'maya-torres', x: null, experience: EXPERIENCE };
  return <CreatorScreen id={id ?? ''} profile resume={resume} extras={extras} leaving={v === 'leaving' ? { endsOn: '2026-12-12', reason: 'Finals are coming up and I cannot keep up with two posts a day.' } : null} onRelease={async () => undefined} onMessage={() => undefined} onPost={(p) => router.push({ pathname: '/dev-preview/brief-post/[id]', params: { id: p.id } })} />;
}
