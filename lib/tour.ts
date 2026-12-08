// Walkthroughs: a spotlight tour over the real screens. A tour is a list of
// steps, each naming the screen it happens on and the thing it points at. A
// screen marks those things with `ref={tourRef('some.id')}` and hosts a
// <TourLayer screen="..."/>; the layer dims everything but the step's target
// and shows its words. Nothing about a screen's own layout changes.
//
// To add another tour: write its steps (and how to get from one screen to the
// next), mark the targets, and call startTour once tourSeen says it is new.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';

export type TourRect = { x: number; y: number; w: number; h: number };

export type TourStep = {
  /** The host screen this step shows on. */
  screen: string;
  /** The marked thing it points at (see tourRef). */
  target: string;
  /** The corner radius of the target, so the spotlight wears its shape. */
  radius?: number;
  title: string;
  body: string;
  /** The button's word; "Next" otherwise. */
  next?: string;
  /** Left out when its target is not on screen (an empty list has no first row). */
  optional?: boolean;
};

export type Tour = {
  id: string;
  steps: TourStep[];
  /** Takes the app from one host screen to the next when a step changes screens. */
  navigate?: (from: string, to: string, nav: { push: (href: string) => void; back: () => void }) => void;
  /** Where the last step's button leaves the person, from the screen it was on. */
  finish?: (from: string, nav: { push: (href: string) => void; back: () => void }) => void;
};

type Measurable = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;

const nodes = new Map<string, Measurable>();
const refs = new Map<string, (node: unknown) => void>();

/** A stable ref for the thing a step points at. Costs nothing while no tour runs. */
export function tourRef(id: string): (node: unknown) => void {
  let ref = refs.get(id);
  if (!ref) {
    ref = (node) => {
      if (node) nodes.set(id, node as Measurable);
      else nodes.delete(id);
    };
    refs.set(id, ref);
  }
  return ref;
}

/** Where a marked thing is on the screen right now; null when it is not there or has no size yet. */
export function measureTarget(id: string): Promise<TourRect | null> {
  return new Promise((resolve) => {
    const node = nodes.get(id);
    if (!node?.measureInWindow) return resolve(null);
    try {
      node.measureInWindow((x, y, w, h) => resolve(w > 0 && h > 0 ? { x, y, w, h } : null));
    } catch {
      resolve(null);
    }
  });
}

type TourState = {
  tour: Tour | null;
  at: number;
  /** When the step last changed, so a screen coming into view mid move is not read as the person leaving. */
  movedAt: number;
  start: (tour: Tour) => void;
  go: (at: number) => void;
  stop: () => void;
};

export const useTour = create<TourState>((set) => ({
  tour: null,
  at: 0,
  movedAt: 0,
  start: (tour) => set({ tour, at: 0, movedAt: Date.now() }),
  go: (at) => set({ at, movedAt: Date.now() }),
  stop: () => set({ tour: null, at: 0 }),
}));

const key = (tourId: string, userId: string) => `noni.tour.${tourId}.${userId}`;

/** This person has been through (or skipped) the tour on this phone. */
export async function tourSeen(tourId: string, userId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(key(tourId, userId))) !== null;
  } catch {
    return true;
  }
}

export async function markTourSeen(tourId: string, userId: string): Promise<void> {
  await AsyncStorage.setItem(key(tourId, userId), '1').catch(() => undefined);
}

/** The first post: from the Post 1 card, through the three ways to make one, to picking a brief. */
export const FIRST_POST_TOUR: Tour = {
  id: 'first-post.5',
  steps: [
    { screen: 'home', target: 'home.post1', radius: 16, title: 'Create your first post', body: 'This is where you complete your daily posts. Once you complete a post, your next one unlocks.', next: 'Get started' },
    { screen: 'create', target: 'create.library', radius: 18, title: 'Already recorded a video?', body: 'Upload a video directly from your camera roll to edit and prepare it for posting.' },
    { screen: 'create', target: 'create.record', radius: 18, title: 'Create something new', body: 'Start with a blank video and create your own content directly inside Noni.' },
    { screen: 'create', target: 'create.briefs', radius: 18, title: 'Need inspiration?', body: 'Explore briefs from your campaign. Guided ones are automated videos, done for you. Outlines give you the idea to film your way.' },
    { screen: 'briefs', target: 'briefs.guided', radius: 999, title: 'Follow a guided brief', body: 'Get step-by-step instructions that guide you through creating a video from start to finish.' },
    { screen: 'briefs', target: 'briefs.outline', radius: 999, title: 'Make it your own', body: 'Get the general concept and direction for a video, with more freedom to create it in your own style.' },
    { screen: 'briefs', target: 'briefs.first', radius: 20, title: 'You’re ready to create', body: 'Choose a brief to start creating content for your campaign.', next: 'Let’s create' },
  ],
  navigate: (from, to, nav) => {
    if (from === 'home' && to === 'create') nav.push('/(creator)/create');
    else if (from === 'create' && to === 'home') nav.back();
    else if (from === 'create' && to === 'briefs') {
      nav.back();
      nav.push('/(creator)/briefs');
    } else if (from === 'briefs' && to === 'create') {
      nav.back();
      nav.push('/(creator)/create');
    }
  },
  // "Let's create" hands them the three ways to post again, to pick one for real.
  finish: (from, nav) => {
    if (from === 'briefs') {
      nav.back();
      nav.push('/(creator)/create');
    }
  },
};
