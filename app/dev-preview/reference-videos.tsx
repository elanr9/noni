import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';

import { ReferenceVideos } from '../../components/admin/v2/setup/ReferenceVideos';

const SAMPLE = [
  'https://www.tiktok.com/@collegesoccertips/video/7300000000000000001',
  'https://www.instagram.com/reel/C0abcdEFGhi/',
  'https://www.tiktok.com/@recruitingcoach/video/7300000000000000002',
  'https://www.tiktok.com/@d1bound/video/7300000000000000003',
  'https://www.instagram.com/reel/C1abcdEFGhi/',
];

// Dev only: the manager's reference videos step. ?n=N starts with N filled; Paste adds the next sample.
export default function Preview() {
  const { n } = useLocalSearchParams<{ n?: string }>();
  const [links, setLinks] = useState(SAMPLE.slice(0, Math.min(5, Number(n ?? 0))));
  return (
    <ReferenceVideos
      links={links}
      onPaste={() => setLinks((l) => SAMPLE.slice(0, l.length + 1))}
      onRemove={(at) => setLinks((l) => l.filter((_, i) => i !== at))}
      onOpen={() => undefined}
      onDone={() => undefined}
      onBack={() => undefined}
    />
  );
}
