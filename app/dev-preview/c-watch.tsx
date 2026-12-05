import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import { PostFrame } from '../../components/admin/v2/posts/PostFrame';
import { WatchScreen } from '../../components/creator/v2/WatchScreen';
import { useLibStore } from '../../lib/brief-library-api';
import { topPosts } from '../../lib/inspiration';
import { useV2Data } from '../../lib/v2-posts';

/** Dev only: a top post opened from Home. ?brief=0 shows a post whose brief is gone. */
export default function Preview() {
  const { brief } = useLocalSearchParams<{ brief?: string }>();
  const posts = useV2Data((s) => s.posts);
  const briefs = useLibStore((s) => s.briefs);
  const top = topPosts(posts)[0];
  if (!top) return <View />;
  return (
    <WatchScreen
      title={top.post.title}
      creatorName={top.post.creatorName}
      views={top.views}
      postUrl="https://www.tiktok.com/@noni/video/1"
      brief={brief === '0' ? null : (briefs.find((b) => b.kind === 'Guided') ?? null)}
      media={({ width, height }) => <PostFrame post={top.post} width={width} height={height} radius={20} />}
      onOpenLink={() => undefined}
      onUse={() => undefined}
      onScratch={() => undefined}
    />
  );
}
