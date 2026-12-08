// How fast the preview plays right now: 1, or 2 while a finger holds the video in watch mode.
import { create } from 'zustand';

export const usePlaybackRate = create<{ rate: number; setRate(rate: number): void }>((set) => ({
  rate: 1,
  setRate(rate) {
    set({ rate });
  },
}));
