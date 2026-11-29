// A post the team shared in chat that is not the creator's own: watch it, see
// whose it is. Nothing to do here, so there are no actions. The creator's own
// posts open on posts/[id].
import { useCallback, useEffect, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import { EmptyHero, SlidesHero, VideoHero, postStateOf } from '../../../components/creator/v2/PostDetailScreen';
import { Button, Icon, Screen, Skeleton } from '../../../components/v2';
import { useAuth } from '../../../lib/auth';
import { loadCreatorPostDetail, type CreatorPostDetail } from '../../../lib/creator-post-detail';
import { listPostSummaries } from '../../../lib/post-events';
import { color, radius, text } from '../../../theme/v2';

type State = { detail: CreatorPostDetail; creatorName: string } | 'missing' | 'failed' | null;

export default function SharedPostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { width: W, height: H } = useWindowDimensions();
  const { profile } = useAuth();
  const companyId = profile?.active_company_id ?? null;
  const meId = profile?.id ?? null;
  const [state, setState] = useState<State>(null);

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
  const mine = typeof state === 'object' && state !== null && state.detail.assignment.creator_id === meId;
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
  return (
    <Screen back title="Post">
      <Animated.View entering={FadeIn.duration(220)} style={{ alignItems: 'center', paddingTop: 8, paddingHorizontal: 20 }}>
        {detail.media.length === 0 ? (
          <EmptyHero width={heroW} height={heroH} state={postStateOf(detail.assignment.status)} />
        ) : detail.slideshow ? (
          <SlidesHero uris={detail.media} width={heroW} height={heroH} rendering={false} />
        ) : (
          <VideoHero uri={detail.media[0]} width={heroW} height={heroH} rendering={false} />
        )}
        <Text numberOfLines={2} style={[text.card, { textAlign: 'center', marginTop: 16 }]}>{title}</Text>
        <Text numberOfLines={1} style={[text.meta, { marginTop: 4 }]}>{creatorName}</Text>
      </Animated.View>
    </Screen>
  );
}
