import { useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { HomeScreen } from '../../components/creator/v2/HomeScreen';
import type { Brief } from '../../lib/brief-library';
import { useLibStore } from '../../lib/brief-library-api';
import { sampleTeam } from '../../lib/v2-preview-data';
import { useV2Data } from '../../lib/v2-posts';

const brief = (id: string, type: Brief['type'], kind: Brief['kind'], title: string): Brief => ({ id, type, kind, title, notes: '', link: '', by: 'Noni', ts: 0, audio: null, clips: null, g: null, lt: null, from: null, caption: '', tags: [] });
const BRIEFS = [
  brief('b1', 'Talking Head', 'Guided', 'How to make a perfect highlight video from one game'),
  brief('b2', 'Talking Head', 'Guided', 'How to reply to a college coach'),
  brief('b3', 'Slideshow', 'Outline', 'Getting recruited when no coach knows you'),
];

/** Dev only. ?as=adri|jess|rya|noah|lena shows that sample creator's week; &wk=1 makes the campaign Monday to Friday; &briefs=1 adds sample briefs. */
export default function Preview() {
  const { as, wk, briefs } = useLocalSearchParams<{ as?: string; wk?: string; briefs?: string }>();
  useEffect(() => {
    if (as) useV2Data.setState(sampleTeam());
  }, [as]);
  useEffect(() => {
    if (briefs) useLibStore.setState({ briefs: BRIEFS });
  }, [briefs]);
  return <HomeScreen meId={as ?? 'fab'} firstName="Fabrizio" photo="https://i.pravatar.cc/120?img=12" earnedCents={18450} onPost={() => undefined} perDayMax={3} postDays={wk === '1' ? [1, 2, 3, 4, 5] : null} onCreate={() => undefined} onAllBriefs={() => undefined} inspirationTab={briefs ? 'briefs' : undefined} />;
}
