/**
 * The caption a manager's post carries. Nobody types it: the brief-caption
 * function writes it from the post right after the post is saved, and it
 * lands on the post here. A post that has one keeps it.
 */
import { useLibStore } from './brief-library-api';
import { supabase } from './supabase';

const runs = new Set<string>();

/** Asks for the saved post's caption and puts it on the post. Quiet: a save never waits on it or fails for it. */
export function writeBriefCaption(id: string): void {
  if (runs.has(id)) return;
  runs.add(id);
  void supabase.functions
    .invoke<{ caption?: string }>('brief-caption', { body: { library_brief_id: id }, timeout: 70_000 })
    .then(({ data }) => {
      const caption = typeof data?.caption === 'string' ? data.caption.trim() : '';
      if (!caption) return;
      // The post's time stays: this is not an edit of it, and the server already holds the caption.
      useLibStore.setState((st) => ({ briefs: st.briefs.map((b) => (b.id === id && !b.caption ? { ...b, caption, g: b.g ? { ...b.g, caption } : b.g } : b)) }));
    })
    .catch(() => undefined)
    .finally(() => runs.delete(id));
}
