import { useLocalSearchParams, useRouter } from 'expo-router';

import { CreatorSlides } from '../../components/creator/v2/slides/CreatorSlides';
import { useLibStore } from '../../lib/brief-library-api';

/** Dev only: the creator slideshow on a guided brief, or `?free=1` from scratch. */
export default function Preview() {
  const router = useRouter();
  const { free } = useLocalSearchParams<{ free?: string }>();
  const brief = useLibStore((s) => s.briefs.find((b) => b.kind === 'Guided' && b.type === 'Slideshow'));
  if (!brief && !free) return null;
  return <CreatorSlides brief={free ? null : brief} handle="@fabri.fv" onClose={() => router.back()} onSubmit={async () => undefined} onSent={() => router.back()} />;
}
