// The last look before a slideshow is sent: the post as the feed shows it, at TikTok's own shape, with every word,
// picture and the caption on it. It swipes slide to slide the way the post will, and Send is the only way on.
import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, editor } from '../../../../theme/v2';
import { Icon, Press } from '../../../v2';
import { SlideView, type EdSlide } from '../slideshow/SlideView';
import { TikTokChrome } from '../story/TikTokChrome';

const DOTS_H = 28;
const ACTION_H = 64;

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
              <TikTokChrome handle={handle} caption={caption} width={fw} />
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
