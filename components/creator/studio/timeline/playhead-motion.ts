// Whether the playhead is really moving while Play is on. A preview that is
// waiting (a file still opening, a player not started yet) sets this to 0 so
// the timeline stands still with it instead of running ahead.
import { makeMutable } from 'react-native-reanimated';

export const playheadMoving = makeMutable(1);
