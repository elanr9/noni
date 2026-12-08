import { useEffect } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import { BriefList } from '../../components/admin/v2/briefs/BriefList';
import { CreateSheet } from '../../components/creator/v2/CreateSheet';
import { HomeScreen } from '../../components/creator/v2/HomeScreen';
import { Screen } from '../../components/v2';
import { TourLayer } from '../../components/v2/tour/TourLayer';
import { FIRST_POST_TOUR, useTour } from '../../lib/tour';
import { color } from '../../theme/v2';

// Dev only: one step of the first post walkthrough on its own screen. ?at=0..6. Next and Back move within a screen only.
export default function Preview() {
  const { at } = useLocalSearchParams<{ at?: string }>();
  const n = Math.max(0, Math.min(FIRST_POST_TOUR.steps.length - 1, Number(at ?? 0)));
  const screen = FIRST_POST_TOUR.steps[n].screen;
  useEffect(() => {
    useTour.getState().start({ ...FIRST_POST_TOUR, navigate: undefined });
    useTour.getState().go(n);
    return () => useTour.getState().stop();
  }, [n]);
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      {screen === 'home' ? (
        <HomeScreen meId="fab" firstName="Fabrizio" earnedCents={0} onPost={() => undefined} perDay={3} perDayMax={3} peekAhead onCreate={() => undefined} onAllBriefs={() => undefined} />
      ) : screen === 'create' ? (
        <CreateSheet onClose={() => undefined} onPick={() => undefined} />
      ) : (
        <Screen>
          <BriefList tour back title="Briefs" empty="Nothing here yet." onOpen={() => undefined} />
        </Screen>
      )}
      {screen === 'create' ? null : <TourLayer screen={screen} />}
    </View>
  );
}
