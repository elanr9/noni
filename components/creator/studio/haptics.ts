// The editor's haptics: one small vocabulary so every gesture answers the
// same way. All of them are silent where the device has no engine (web).
import * as Haptics from 'expo-haptics';

const quiet = () => undefined;

/** A snap, a slot change, a limit reached. */
export function tick(): void {
  Haptics.selectionAsync().catch(quiet);
}

/** Touching a control or selecting something. */
export function soft(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(quiet);
}

/** Picking a clip up, dropping it, a split. */
export function thud(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(quiet);
}

/** A delete. */
export function rigid(): void {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid).catch(quiet);
}
