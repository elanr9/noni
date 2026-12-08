// Catching a preview that stopped by itself while the button says playing.

/** How often a playing preview is checked for a picture that stands still. */
export const STALL_CHECK_MS = 100;
/** This close to the end of a clip's file, in seconds, a stopped player has finished, not stalled. */
export const END_SLACK_S = 0.06;
/** After this many restarts in a row that did not take, playback is switched off so the button shows paused. */
export const STALL_TRIES = 15;
