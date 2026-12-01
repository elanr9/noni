// What Noni took from an uploaded brief, for the manager to correct before a
// single post is made: its rules word for word, the posts it will make, what
// it says about the product, and what is missing when something is. Tabs, not
// one long form. Everything is changed by tapping it: a rule opens to be
// reworded or removed, a product line opens to be rewritten, a missing answer
// opens to be typed.
import { useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { postsToMake, rewordRule, type BriefRule, type Understanding } from '../../../../lib/brief-import';
import { uid, type BriefType } from '../../../../lib/brief-library';
import { color, radius, shadow, space, text } from '../../../../theme/v2';
import { Button, Footer, Icon, Press, PushHeader, Seg, Sheet } from '../../../v2';
import { TypeTile } from '../briefs/TypeTile';

const RULE_LABEL: Record<BriefRule['kind'], string> = {
  say: 'Must say',
  show: 'Must show',
  never_say: 'Never say',
  never_show: 'Never show',
  tag: 'Tags',
  disclosure: 'Disclosure',
  cta: 'Call to action',
  claim: 'Claims',
  format: 'Format',
  tone: 'Tone',
  other: 'Rule',
};
const HELD_LABEL = { script: 'Script', template: 'Template', idea: 'Idea', reference: 'Reference' } as const;
const posts = (n: number) => (n === 1 ? '1 post' : `${n} posts`);

type Tab = 'rules' | 'posts' | 'product' | 'missing';
/** One thing open to be typed: its label, its words, and where they go. */
type Editing = { title: string; value: string; max: number; save: (value: string) => void; remove?: () => void };

const CARD = { borderRadius: radius.card, backgroundColor: color.card, ...shadow.card } as const;

export interface UnderstoodProps {
  understanding: Understanding;
  onChange: (next: Understanding) => void;
  onClose: () => void;
  onMake: () => void;
  /** The posts are being asked for. */
  making: boolean;
  topInset: number;
}

export function Understood({ understanding: u, onChange, onClose, onMake, making, topInset }: UnderstoodProps) {
  const [tab, setTab] = useState<Tab>('rules');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [draft, setDraft] = useState('');
  const count = postsToMake(u);
  const held = u.examples.filter((e) => e.kind !== 'reference');
  // What the batch is built from: the posts the brief holds, or what it wants posts about.
  const sources: { key: string; type: BriefType | null; title: string; meta: string }[] = held.length
    ? held.map((e) => ({ key: e.name, type: e.type, title: e.name, meta: HELD_LABEL[e.kind] }))
    : u.angles.map((a) => ({ key: a, type: null, title: a, meta: '' }));

  const open = (e: Editing) => {
    setDraft(e.value);
    setEditing(e);
  };
  const done = () => {
    const words = draft.trim();
    if (editing) editing.save(words);
    setEditing(null);
  };

  const setRule = (id: string, words: string) => onChange({ ...u, rules: words ? u.rules.map((r) => (r.id === id ? rewordRule(r, words) : r)) : u.rules.filter((r) => r.id !== id) });
  const dropRule = (id: string) => onChange({ ...u, rules: u.rules.filter((r) => r.id !== id) });
  const addRule = () =>
    open({
      title: 'New rule',
      value: '',
      max: 600,
      save: (words) => {
        if (words) onChange({ ...u, rules: [...u.rules, { id: `m${uid()}`, kind: 'other', text: words, applies: '', need: 'judge', where: 'anywhere', exact: [], byManager: true }] });
      },
    });

  const options = [
    { key: 'rules' as const, label: 'Rules', count: u.rules.length },
    { key: 'posts' as const, label: 'Posts', ...(count ? { count } : {}) },
    { key: 'product' as const, label: 'Product' },
    ...(u.gaps.length ? [{ key: 'missing' as const, label: 'Missing', count: u.gaps.length }] : []),
  ];

  const product: { label: string; value: string; max: number; set: (v: string) => Understanding }[] = [
    { label: 'Name', value: u.productName, max: 80, set: (v) => ({ ...u, productName: v }) },
    { label: 'What it is', value: u.product, max: 2400, set: (v) => ({ ...u, product: v }) },
    { label: 'Who it is for', value: u.audience, max: 1200, set: (v) => ({ ...u, audience: v }) },
    { label: 'How to sound', value: u.tone, max: 1200, set: (v) => ({ ...u, tone: v }) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: color.bg, paddingTop: topInset }}>
      <PushHeader close onBack={onClose} />
      <View style={{ paddingHorizontal: space.screen, paddingBottom: 14, gap: 14 }}>
        <Text style={[text.title, { fontSize: 28, lineHeight: 34 }]}>Noni read your brief</Text>
        <Seg options={options} value={tab} onChange={setTab} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.screen, paddingTop: 2, paddingBottom: 24, gap: 10 }}>
        {tab === 'rules' ? (
          <>
            {u.rules.map((r) => {
              const never = r.kind === 'never_say' || r.kind === 'never_show';
              return (
                <Animated.View key={r.id} exiting={FadeOut.duration(140)} layout={LinearTransition.duration(180)}>
                  <Press
                    accessibilityRole="button"
                    accessibilityLabel={`${RULE_LABEL[r.kind]}. ${r.text}. Change`}
                    onPress={() => open({ title: RULE_LABEL[r.kind], value: r.text, max: 600, save: (words) => setRule(r.id, words), remove: () => dropRule(r.id) })}
                    style={[CARD, { paddingVertical: 12, paddingLeft: 14, paddingRight: 12, gap: 4 }]}
                  >
                    <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', color: never ? color.pink : color.blueDeep }}>{RULE_LABEL[r.kind]}</Text>
                    <Text numberOfLines={4} style={{ fontSize: 15, lineHeight: 21, fontWeight: '600', color: color.ink }}>
                      {r.text}
                      {r.applies ? <Text style={{ color: color.grey3 }}> ({r.applies})</Text> : null}
                    </Text>
                  </Press>
                </Animated.View>
              );
            })}
            <Animated.View layout={LinearTransition.duration(180)}>
              <Press accessibilityRole="button" accessibilityLabel="Add rule" onPress={addRule} style={[CARD, { flexDirection: 'row', alignItems: 'center', gap: 12, height: 60, paddingHorizontal: 14 }]}>
                <View style={{ width: 32, height: 32, borderRadius: radius.pill, backgroundColor: color.blue, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="add" size={20} weight={700} color={color.white} />
                </View>
                <Text style={{ fontSize: 16, lineHeight: 20, fontWeight: '600', color: color.ink }}>Add rule</Text>
              </Press>
            </Animated.View>
          </>
        ) : null}

        {tab === 'posts' ? (
          <Animated.View entering={FadeIn.duration(180)} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
              <Text style={{ fontSize: count ? 44 : 28, lineHeight: count ? 48 : 34, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] }}>{count ?? 'One per idea'}</Text>
              {count ? <Text style={text.meta}>{u.asked > 0 ? 'asked for' : 'in the brief'}</Text> : null}
            </View>
            {sources.map((s) => (
              <View key={s.key} style={[CARD, { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, paddingHorizontal: 12 }]}>
                {s.type ? <TypeTile type={s.type} size={32} /> : null}
                <Text numberOfLines={2} style={{ flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: color.ink }}>
                  {s.title}
                </Text>
                {s.meta ? <Text style={text.meta}>{s.meta}</Text> : null}
              </View>
            ))}
          </Animated.View>
        ) : null}

        {tab === 'product' ? (
          <Animated.View entering={FadeIn.duration(180)} style={{ gap: 10 }}>
            {product.map((f) => (
              <Press
                key={f.label}
                accessibilityRole="button"
                accessibilityLabel={`${f.label}. ${f.value || 'Empty'}. Change`}
                onPress={() => open({ title: f.label, value: f.value, max: f.max, save: (words) => onChange(f.set(words)) })}
                style={[CARD, { paddingVertical: 12, paddingLeft: 14, paddingRight: 12, gap: 4 }]}
              >
                <Text style={{ fontSize: 12, lineHeight: 16, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', color: color.grey4 }}>{f.label}</Text>
                <Text numberOfLines={5} style={{ fontSize: 15, lineHeight: 21, fontWeight: '600', color: f.value ? color.ink : color.grey3 }}>
                  {f.value || 'Add'}
                </Text>
              </Press>
            ))}
          </Animated.View>
        ) : null}

        {tab === 'missing' ? (
          <Animated.View entering={FadeIn.duration(180)} style={{ gap: 10 }}>
            {u.gaps.map((g, i) => (
              <Press
                key={g.question}
                accessibilityRole="button"
                accessibilityLabel={`${g.question}. ${g.answer || 'Answer'}`}
                onPress={() => open({ title: g.question, value: g.answer ?? '', max: 600, save: (words) => onChange({ ...u, gaps: u.gaps.map((x, j) => (j === i ? { ...x, answer: words } : x)) }) })}
                style={[CARD, { paddingVertical: 12, paddingLeft: 14, paddingRight: 12, gap: 4 }]}
              >
                <Text style={{ fontSize: 15, lineHeight: 21, fontWeight: '700', color: color.ink }}>{g.question}</Text>
                <Text numberOfLines={3} style={{ fontSize: 15, lineHeight: 21, fontWeight: '600', color: g.answer ? color.blueDeep : color.grey3 }}>
                  {g.answer || 'Answer'}
                </Text>
              </Press>
            ))}
          </Animated.View>
        ) : null}
      </ScrollView>

      <Footer>
        <Button label={making ? 'Starting' : count ? `Make ${posts(count)}` : 'Make posts'} icon={making ? undefined : 'auto_awesome'} disabled={making} onPress={onMake} />
      </Footer>

      <Sheet
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.title}
        footer={
          <>
            {editing?.remove ? (
              <Button
                variant="quiet"
                label="Remove"
                onPress={() => {
                  editing.remove?.();
                  setEditing(null);
                }}
              />
            ) : null}
            <Button label="Done" onPress={done} />
          </>
        }
      >
        <TextInput
          value={draft}
          onChangeText={(t) => setDraft(t.slice(0, editing?.max ?? 600))}
          multiline
          autoFocus
          accessibilityLabel={editing?.title}
          placeholderTextColor={color.grey3}
          style={{ minHeight: 96, maxHeight: 200, fontSize: 17, lineHeight: 24, color: color.ink, textAlignVertical: 'top', paddingVertical: 4 }}
        />
      </Sheet>
    </View>
  );
}
