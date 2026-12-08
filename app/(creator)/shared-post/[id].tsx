// A post that is not the creator's own, shared in chat or picked from Home's
// top posts: watch it, see whose it is, and make the same post from the brief
// it came from. The creator's own posts open on posts/[id], unless one was
// opened from the top posts to be made again (?inspo=1).
import { useCallback, useEffect, useState } from 'react';
import { Linking, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { EmptyHero, SlidesHero, VideoHero, postStateOf } from '../../../components/creator/v2/PostDetailScreen';
import { WatchScreen } from '../../../components/creator/v2/WatchScreen';
import { Button, Icon, Screen, Skeleton } from '../../../components/v2';
import { toast } from '../../../components/v2/Toast';
import { useAuth } from '../../../lib/auth';
import { useLibStore } from '../../../lib/brief-library-api';
import { loadCreatorPostDetail, type CreatorPostDetail } from '../../../lib/creator-post-detail';
import { listPostSummaries } from '../../../lib/post-events';
import { useV2Data } from '../../../lib/v2-posts';
import { color, radius, text } from '../../../theme/v2';

type State = { detail: CreatorPostDetail; creatorName: string } | 'missing' | 'failed' | null;

export default function SharedPostScreen() {
  const { id, inspo } = useLocalSearchParams<{ id: string; inspo?: string }>();
  const router = useRouter();
  const { width: W, height: H } = useWindowDimensions();
  const { profile } = useAuth();
  const companyId = profile?.active_company_id ?? null;
  const meId = profile?.id ?? null;
  const [state, setState] = useState<State>(null);
  // Views, the link and the brief it was made from come with the posts and briefs already on the phone.
  const post = useV2Data((s) => s.posts.find((p) => p.assignmentId === id));
  const loadBriefs = useLibStore((s) => s.load);
  const briefId = post?.libraryBriefId ?? (typeof state === 'object' && state !== null ? state.detail.assignment.library_brief_id : null) ?? null;
  const brief = useLibStore((s) => (s.companyId === companyId && briefId ? s.briefs.find((b) => b.id === briefId) : undefined));
  const postUrl = post?.postUrl ?? (typeof state === 'object' && state !== null ? state.detail.assignment.post_url : null) ?? null;
  useEffect(() => {
    if (companyId) void loadBriefs(companyId);
  }, [companyId, loadBriefs]);

  const load = useCallback(async () => {
    if (!companyId || !id) return;
    try {
      const [detail, summaries] = await Promise.all([loadCreatorPostDetail(companyId, id), listPostSummaries(companyId, [id])]);
      if (!detail) {
        setState('missing');
        return;
      }
      setState({ detail, creatorName: summaries.get(id)?.creatorName ?? 'Creator' });
    } catch {
      setState('failed');
    }
  }, [companyId, id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Their own post has its own screen, with its numbers and next step.
  const mine = inspo !== '1' && typeof state === 'object' && state !== null && state.detail.assignment.creator_id === meId;
  useEffect(() => {
    if (mine && id) router.replace(`/(creator)/posts/${id}`);
  }, [mine, id, router]);

  // The media fills what is left under the header and above the title, at 9:16.
  const heroH = Math.min(H * 0.62, ((W - 80) * 16) / 9);
  const heroW = (heroH * 9) / 16;

  if (state === 'missing' || state === 'failed') {
    return (
      <Screen back title="Post">
        <Animated.View entering={FadeIn.duration(200)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingBottom: 80 }}>
          <Icon name={state === 'missing' ? 'search' : 'cloud_off'} size={40} color={color.grey3} style={{ width: 52, height: 52, lineHeight: 52 }} />
          <Text style={text.card}>{state === 'missing' ? 'Post not found' : 'Could not load'}</Text>
          {state === 'failed' ? <Button pill variant="secondary" label="Retry" icon="refresh" onPress={() => {
            setState(null);
            void load();
          }} /> : null}
        </Animated.View>
      </Screen>
    );
  }

  if (state === null || mine) {
    return (
      <Screen back title="Post">
        <View style={{ alignItems: 'center', gap: 16, paddingTop: 8 }}>
          <Skeleton w={heroW} h={heroH} r={radius.sheet} />
          <Skeleton w={200} h={24} />
        </View>
      </Screen>
    );
  }

  const { detail, creatorName } = state;
  const title = detail.assignment.briefs?.title?.trim() || 'Post';
  // Its own post waits for the redirect above, unless it was opened to copy.
  return (
    <WatchScreen
      title={title}
      creatorName={creatorName}
      views={post?.views ?? 0}
      postUrl={postUrl}
      brief={brief ?? null}
      media={({ width, height }) =>
        detail.media.length === 0 ? (
          <EmptyHero width={width} height={height} state={postStateOf(detail.assignment.status)} />
        ) : detail.slideshow ? (
          <SlidesHero uris={detail.media} width={width} height={height} rendering={false} />
        ) : (
          <VideoHero uri={detail.media[0]} width={width} height={height} rendering={false} />
        )
      }
      onOpenLink={postUrl ? () => void Linking.openURL(postUrl).catch(() => toast.error('Could not open the post')) : undefined}
      onUse={brief ? () => router.replace({ pathname: '/(creator)/open-brief/[id]', params: { id: brief.id, fresh: '1' } }) : undefined}
      onScratch={() => router.replace({ pathname: '/(creator)/capture', params: { mode: 'free' } })}
    />
  );
}
