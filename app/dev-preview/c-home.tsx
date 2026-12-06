import { useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { HomeScreen } from '../../components/creator/v2/HomeScreen';
import type { Brief } from '../../lib/brief-library';
import { useLibStore } from '../../lib/brief-library-api';
import { useCampaignAttention } from '../../lib/campaign-attention';
import { sampleTeam } from '../../lib/v2-preview-data';
import { useV2Data } from '../../lib/v2-posts';

const brief = (id: string, type: Brief['type'], kind: Brief['kind'], title: string): Brief => ({ id, type, kind, title, notes: '', link: '', by: 'Noni', ts: 0, audio: null, clips: null, g: null, lt: null, from: null, caption: '', tags: [] });
const BRIEFS = [
  brief('b1', 'Talking Head', 'Guided', 'How to make a perfect highlight video from one game'),
  brief('b2', 'Talking Head', 'Guided', 'How to reply to a college coach'),
  brief('b3', 'Slideshow', 'Outline', 'Getting recruited when no coach knows you'),
  brief('b4', 'Talking Head', 'Outline', '3 biggest mistakes in college soccer recruitment'),
  brief('b5', 'Long Text', 'Outline', 'How to email a college soccer coach'),
  brief('b6', 'Greenscreen', 'Guided', 'Starting recruiting over: list, email, follow up'),
];

/** Dev only. ?as=adri|jess|rya|noah|lena shows that sample creator's week (and the team's posts); &wk=1 makes the campaign Monday to Friday; &briefs=1 adds sample briefs and makes the team's posts from them; &posts=0 is a campaign with nothing live yet. */
export default function Preview() {
  const { as, wk, briefs, posts } = useLocalSearchParams<{ as?: string; wk?: string; briefs?: string; posts?: string }>();
  useEffect(() => {
    if (posts === '0') {
      useV2Data.setState({ posts: [] });
      // Set up and ready to post, so the week shows with nothing in it yet.
      useCampaignAttention.setState({ setup: { all: { complete: true } as never } });
    }
    else if (as) {
      const team = sampleTeam();
      useV2Data.setState(briefs ? { ...team, posts: team.posts.map((p, i) => ({ ...p, libraryBriefId: BRIEFS[i % BRIEFS.length].id })) } : team);
    }
  }, [as, briefs, posts]);
  useEffect(() => {
    if (briefs) useLibStore.setState({ briefs: BRIEFS });
  }, [briefs]);
  return <HomeScreen meId={as ?? 'fab'} firstName="Fabrizio" photo="https://i.pravatar.cc/120?img=12" earnedCents={posts === '0' ? 0 : 18450} onPost={() => undefined} perDayMax={3} postDays={wk === '1' ? [1, 2, 3, 4, 5] : null} onCreate={() => undefined} onAllBriefs={() => undefined} />;
}
