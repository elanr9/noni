// The last look before a slideshow is sent: the post as the feed shows it, at TikTok's own shape, with every word,
// picture and the caption on it. It swipes slide to slide the way the post will, and Send is the only way on.
import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, editor } from '../../../../theme/v2';
import { Icon, Press, type IconName } from '../../../v2';
import { SlideView, type EdSlide } from '../slideshow/SlideView';

const DOTS_H = 28;
const ACTION_H = 64;

/** Steps of shade, clear at the top and darkest at the bottom: the fade under the caption, drawn as plain strips. */
const SHADE = Array.from({ length: 14 }, (_, k) => (0.62 * (k + 1) * (k + 1)) / (14 * 14));

/**
 * What TikTok lays over a photo post, and nothing else: the buttons down the right, and the handle, the Photo mark
 * and the caption at the bottom left over a soft fade. No feed tabs and no bars across the picture.
 */
function PostChrome({ handle, caption, width, height }: { handle?: string; caption: string; width: number; height: number }) {
  const k = width / 300;
  const fade = height * 0.34;
  const side = (name: IconName, flip = false) => (
    <View key={name} style={{ alignItems: 'center', gap: 2 * k, marginTop: 14 * k }}>
      <Icon name={name} size={30 * k} color={editor.white} style={flip ? { transform: [{ scaleX: -1 }] } : undefined} />
      <Text allowFontScaling={false} style={{ fontSize: 11 * k, lineHeight: 14 * k, fontWeight: '600', color: editor.white }}>0</Text>
    </View>
  );
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: fade }}>
        {SHADE.map((a, i) => (
          <View key={i} style={{ flex: 1, backgroundColor: `rgba(0,0,0,${a.toFixed(3)})` }} />
        ))}
      </View>
      <View style={{ position: 'absolute', right: 10 * k, bottom: 22 * k, width: 44 * k, alignItems: 'center' }}>
        <View style={{ width: 40 * k, height: 40 * k, borderRadius: 999, borderWidth: 1.5 * k, borderColor: editor.white, backgroundColor: editor.w25, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="person" size={24 * k} color={editor.white} />
        </View>
        {side('favorite')}
        {side('mode_comment')}
        {side('bookmark')}
        {side('reply', true)}
      </View>
      <View style={{ position: 'absolute', left: 12 * k, right: 66 * k, bottom: 22 * k }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 * k }}>
          <Text allowFontScaling={false} numberOfLines={1} style={{ flexShrink: 1, fontSize: 15 * k, lineHeight: 20 * k, fontWeight: '700', color: editor.white }}>{(handle ?? '').replace(/^@/, '')}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 * k, height: 18 * k, paddingHorizontal: 6 * k, borderRadius: 4 * k, backgroundColor: editor.w25 }}>
            <Icon name="photo_library" size={11 * k} color={editor.white} />
            <Text allowFontScaling={false} style={{ fontSize: 11 * k, lineHeight: 14 * k, fontWeight: '700', color: editor.white }}>Photo</Text>
          </View>
        </View>
        {caption ? (
          <Text allowFontScaling={false} numberOfLines={2} style={{ marginTop: 4 * k, fontSize: 13 * k, lineHeight: 18 * k, color: editor.white }}>
            {caption}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function ReviewSlides({ slides, handle, caption, sendLabel, sending, onBack, onSend }: { slides: EdSlide[]; handle?: string; caption: string; sendLabel: string; sending: boolean; onBack: () => void; onSend: () => void }) {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const bottom = Math.max(insets.bottom, 12);
  // The same frame the editor draws on, so nothing moves between the two.
  const stageH = Math.max(160, win.height - insets.top - DOTS_H - ACTION_H - bottom);
  const fw = Math.min(win.width, Math.floor((stageH * 9) / 16));
  const fh = Math.round((fw * 16) / 9);
  const [i, setI] = useState(0);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const k = Math.round(e.nativeEvent.contentOffset.x / win.width);
    if (k !== i && k >= 0 && k < slides.length) setI(k);
  };

  return (
    <Animated.View entering={FadeIn.duration(180)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: editor.black, paddingTop: insets.top }}>
      <ScrollView ref={list} horizontal pagingEnabled bounces={false} showsHorizontalScrollIndicator={false} scrollEventThrottle={16} onScroll={onScroll} style={{ height: stageH, flexGrow: 0 }}>
        {slides.map((s, k) => (
          <View key={s.id} style={{ width: win.width, height: stageH, alignItems: 'center', justifyContent: 'center' }}>
            <SlideView slide={s} width={fw} height={fh} radius={14}>
              <PostChrome handle={handle} caption={caption} width={fw} height={fh} />
              {slides.length > 1 ? (
                <View pointerEvents="none" style={{ position: 'absolute', top: 12, right: 12, height: 24, paddingHorizontal: 9, borderRadius: 12, backgroundColor: editor.k45, justifyContent: 'center' }}>
                  <Text allowFontScaling={false} style={{ fontSize: 12, lineHeight: 16, fontWeight: '700', color: editor.white }}>{`${k + 1}/${slides.length}`}</Text>
                </View>
              ) : null}
            </SlideView>
          </View>
        ))}
      </ScrollView>
      <View style={{ height: DOTS_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
        {slides.length > 1
          ? slides.map((s, k) => (
              <Press key={s.id} accessibilityRole="button" accessibilityLabel={`Slide ${k + 1}`} accessibilityState={{ selected: k === i }} onPress={() => list.current?.scrollTo({ x: k * win.width, animated: true })} hitSlop={{ top: 12, bottom: 12, left: 3, right: 3 }} style={{ width: k === i ? 8 : 6, height: k === i ? 8 : 6, borderRadius: 4, backgroundColor: k === i ? editor.white : editor.w40 }} />
            ))
          : null}
      </View>
      <View style={{ height: ACTION_H, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Press accessibilityRole="button" accessibilityLabel="Back to editing" disabled={sending} onPress={onBack} hitSlop={6} style={{ width: 52, height: 52, borderRadius: 999, backgroundColor: editor.w14, alignItems: 'center', justifyContent: 'center', opacity: sending ? 0.4 : 1 }}>
          <Icon name="chevron_left" size={28} color={editor.white} />
        </Press>
        <Press accessibilityRole="button" accessibilityLabel={sendLabel} disabled={sending} onPress={onSend} style={{ flex: 1, height: 52, borderRadius: 999, backgroundColor: sending ? editor.w14 : color.blue, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          {sending ? null : <Icon name="send" size={20} color={editor.white} />}
          <Text allowFontScaling={false} style={{ fontSize: 17, lineHeight: 22, fontWeight: '700', color: sending ? editor.w70 : editor.white }}>{sendLabel}</Text>
        </Press>
      </View>
    </Animated.View>
  );
}
