import { useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { HomeScreen } from '../../components/creator/v2/HomeScreen';
import type { Brief } from '../../lib/brief-library';
import { useLibStore } from '../../lib/brief-library-api';
import { useCampaignAttention } from '../../lib/campaign-attention';
import { sampleTeam } from '../../lib/v2-preview-data';
import { useV2Data } from '../../lib/v2-posts';
import { DEMO_LINKS, DEMO_STATS, useViralWinners } from '../../lib/dev-viral';

const brief = (id: string, type: Brief['type'], kind: Brief['kind'], title: string): Brief => ({ id, type, kind, title, notes: '', link: '', by: 'Noni', ts: 0, audio: null, clips: null, g: null, lt: null, from: null, caption: '', tags: [] });
const BRIEFS = [
  brief('b1', 'Talking Head', 'Guided', 'How to make a perfect highlight video from one game'),
  brief('b2', 'Talking Head', 'Guided', 'How to reply to a college coach'),
  brief('b3', 'Slideshow', 'Outline', 'Getting recruited when no coach knows you'),
  brief('b4', 'Talking Head', 'Outline', '3 biggest mistakes in college soccer recruitment'),
  brief('b5', 'Long Text', 'Outline', 'How to email a college soccer coach'),
  brief('b6', 'Greenscreen', 'Guided', 'Starting recruiting over: list, email, follow up'),
];

/** Dev only. ?as=adri|jess|rya|noah|lena shows that sample creator's week (and the team's posts); &wk=1 makes the campaign Monday to Friday; &briefs=1 adds sample briefs and makes the team's posts from them; &drafts=3 adds that many drafts; &peek=1 asks for three a day and opens the days still to come; &posts=0 is a campaign with nothing live yet; &watch=2, 3 or 4 puts every live post on that many platforms. */
export default function Preview() {
  const { as, wk, briefs, posts, peek, drafts, formats, viral, per, watch } = useLocalSearchParams<{ watch?: string; per?: string; formats?: string; viral?: string; as?: string; wk?: string; briefs?: string; posts?: string; peek?: string; drafts?: string }>();
  useEffect(() => {
    if (posts === '0') {
      useV2Data.setState({ posts: [] });
      // Set up and ready to post, so the week shows with nothing in it yet.
      useCampaignAttention.setState({ setup: { all: { complete: true } as never } });
    }
    else if (as) {
      const base = sampleTeam();
      // &drafts=3: that many unfinished posts of this creator's.
      const open = Array.from({ length: Number(drafts) || 0 }, (_, i) => ({ ...base.posts[0], id: `draft-${i}`, assignmentId: `draft-${i}`, creatorId: as, state: 'Recording' as const, title: `Draft ${i + 1}`, mediaPath: i % 2 ? null : `https://picsum.photos/seed/noni-d${i}/360/560`, mediaFormat: 'photo_carousel' as const, views: 0 }));
      const team = { ...base, posts: [...base.posts, ...open].map((p) => (watch && p.state === 'Posted' ? { ...p, ...DEMO_STATS, postUrl: null, postUrls: Object.fromEntries(Object.entries(DEMO_LINKS).slice(0, Number(watch))) } : p)) };
      useV2Data.setState(briefs ? { ...team, posts: team.posts.map((p, i) => ({ ...p, libraryBriefId: BRIEFS[i % BRIEFS.length].id })) } : team);
    }
  }, [as, briefs, posts, drafts, watch]);
  useEffect(() => {
    if (briefs) useLibStore.setState({ briefs: BRIEFS });
  }, [briefs]);
  // &formats=1 pins two of the campaign's live posts to the day's first and third post.
  const live = useV2Data((st) => st.posts).filter((p) => p.state === 'Posted' && p.assignmentId && p.mediaPath).slice(0, 2).map((p) => p.assignmentId as string);
  // &viral=1 puts a few of TikTok's most viewed videos on the frames.
  const viralWinners = useViralWinners(viral === '1');
  return <HomeScreen demoWinners={viral === '1' ? viralWinners : undefined} meId={as ?? 'fab'} firstName="Fabrizio" photo="https://i.pravatar.cc/120?img=12" earnedCents={posts === '0' ? 0 : 18450} onPost={() => undefined} perDayMax={per ? Number(per) : 3} postDays={wk === '1' ? [1, 2, 3, 4, 5] : null} formats={formats === '1' ? [live[0] ?? '', '', live[1] ?? ''] : null} peekAhead={peek === '1'} perDay={per ? Number(per) : peek === '1' ? 3 : undefined} onCreate={() => undefined} onAllBriefs={() => undefined} />;
}
