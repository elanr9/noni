// The slideshow template editor ("Open template" for a Slideshow), mounted
// over the brief screen. It is the creator's slideshow editor with no photos
// behind the slides: type on a slide, add pictures, add or delete slides.
// Save folds the slides back onto the clips; Back drops the edits.
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { ClipDoc } from '../../../../lib/brief-library';
import { newTemplateSlide, slideshowToSlides, slidesToTemplate, type TemplateSlide } from '../../../../lib/brief-template-slides';
import { motion } from '../../../../theme/v2';
import { SlideshowEditor } from '../../../creator/v2/slideshow/SlideshowEditor';
import type { TemplateEditorProps } from './TemplateEditor';

export function SlideTemplateEditor({ g, startClipId, onChange, onClose }: TemplateEditorProps) {
  const [slides, setSlides] = useState<TemplateSlide[]>(() => slideshowToSlides(g));
  const [idx, setIdx] = useState(() => Math.max(0, slides.findIndex((s) => s.id === startClipId)));
  const i = Math.max(0, Math.min(idx, slides.length - 1));

  const setDoc = (id: string, doc: ClipDoc) => setSlides((ss) => ss.map((s) => (s.id === id ? { ...s, doc } : s)));
  const add = () => {
    const s = newTemplateSlide();
    setSlides((ss) => {
      const a = ss.slice();
      a.splice(i + 1, 0, s);
      return a;
    });
    setIdx(i + 1);
  };
  const del = (id: string) => {
    if (slides.length < 2) return;
    setSlides((ss) => ss.filter((s) => s.id !== id));
    setIdx(Math.min(i, slides.length - 2));
  };
  const save = () => {
    onChange((c) => ({ ...c, clips: slidesToTemplate(slides, c) }));
    onClose();
  };

  return (
    <Animated.View entering={FadeIn.duration(motion.tabInShort)} style={[StyleSheet.absoluteFill, { zIndex: 50 }]}>
      <SlideshowEditor slides={slides} index={i} onIndex={setIdx} onDoc={setDoc} onBack={onClose} backIcon="close" primary={{ label: 'Save', onPress: save }} onAdd={add} onDelete={del} />
    </Animated.View>
  );
}
