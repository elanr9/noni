import { useLocalSearchParams, useRouter } from 'expo-router';

import { ApplicantProfile } from '../../components/admin/v2/review/ApplicantProfile';
import { toast } from '../../components/v2/Toast';
import { PREVIEW_CREATORS } from '../../lib/marketplace-preview';

const EXPERIENCE = [
  { id: 'fieldvision', name: 'FieldVision', logo_path: null, posts: 24, views: 612000, active: true },
  { id: 'lumen-00', name: 'Lumen', logo_path: null, posts: 7, views: 230000, active: false },
];

/** Dev only: one creator's application. ?id=c1 picks the creator, ?v=new is a creator with nothing live and one account, ?v=bare has only a name. */
export default function ApplicantPreview() {
  const router = useRouter();
  const { id, v } = useLocalSearchParams<{ id?: string; v?: string }>();
  const base = PREVIEW_CREATORS.find((c) => c.creator_id === id) ?? PREVIEW_CREATORS[0];
  const creator =
    v === 'new'
      ? { ...base, full_name: 'Elan Romo', age: 23, location: 'Weston, Florida', bio: 'I’m a former college soccer player who is passionate about languages, running, AI/tech, and tennis', languages: ['english', 'french', 'italian', 'portuguese', 'spanish'], niches: ['fitness', 'food', 'sports', 'tech', 'travel'], tiktok: null, youtube: null, instagram: 'elanromo', followers: null, tiktok_followers: null, instagram_followers: null, youtube_followers: null, portfolio: [], total_views: 0, posts_live: 0, application_note: 'I was a former college athlete and experienced this problem myself' }
      : v === 'bare'
        ? { ...base, age: null, location: null, bio: null, languages: [], niches: [], tiktok: null, instagram: null, youtube: null, followers: null, tiktok_followers: null, instagram_followers: null, youtube_followers: null, portfolio: [], total_views: 0, posts_live: 0, application_note: null }
        : base;
  const decide = (accept: boolean) => {
    if (accept) toast.success('Agreement sent');
    else toast.show(`Declined ${creator.full_name?.split(' ')[0] ?? 'Creator'}`);
    router.back();
  };
  return <ApplicantProfile creator={creator} photo={null} extras={v ? { linkedin: null, x: null, experience: [] } : { linkedin: 'maya-torres', x: null, experience: EXPERIENCE }} onDecide={decide} onReport={() => undefined} />;
}
