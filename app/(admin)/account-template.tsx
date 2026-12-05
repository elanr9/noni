// Account template: what every creator account copies, on two tabs that never
// scroll. Profile: the bio, the link in bio, and a screenshot of a profile that
// gets it right, shown full width from its top. Names: three username ideas and
// the profile name, each shown as a creator will get it.
import { useEffect, useState } from 'react';
import { Image, Keyboard, Pressable, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';

import { Button, Field, Icon, Label, Press, Screen, Seg, Skeleton } from '../../components/v2';
import { toast } from '../../components/v2/Toast';
import { displayNameFromIdea, getAccountTemplate, saveAccountTemplate, uploadTemplateAsset, usernameFromIdea, type AccountTemplate } from '../../lib/account-template';
import { useAuth } from '../../lib/auth';
import { signedVerificationUrl } from '../../lib/creator-accounts-api';
import { accountTemplateDone, markTemplateSaved } from '../../lib/setup';
import { color, radius, shadow } from '../../theme/v2';

const EMPTY: AccountTemplate = { instagramBio: '', tiktokBio: '', instagramLink: '', profilePicturePath: null, exampleScreenshotPath: null, niche: '', searchPhrases: [], usernameIdeas: [], displayName: '' };

/** The example's box, width over height: the top of a profile, never a whole phone screen. */
const BOX = 3 / 2;
/** A picture wider than the box gets a shorter box, down to this. */
const BOX_WIDEST = 3;

const TABS = [
  { key: 'profile', label: 'Profile' },
  { key: 'names', label: 'Names' },
] as const;
/** The owner's own examples: the creator's first name goes in front, or where "name" is. */
const IDEA_HINTS = ['.collegerecruiting', '.d1recruit', 'recruitingwithname'];

function same(a: string[], b: string[]) {
  const x = a.map((v) => v.trim()).filter(Boolean);
  const y = b.map((v) => v.trim()).filter(Boolean);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** What a creator gets from the line above it. */
function Result({ children }: { children: string }) {
  return <Text numberOfLines={1} style={{ height: 18, marginTop: 6, marginBottom: 10, marginLeft: 16, fontSize: 13, lineHeight: 18, fontWeight: '600', color: color.grey4 }}>{children}</Text>;
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/(admin)/settings');
}

export default function AccountTemplateScreen() {
  const { profile, permissions } = useAuth();
  const canEdit = permissions.edit_account_template;
  const companyId = profile?.active_company_id ?? null;
  const [template, setTemplate] = useState<AccountTemplate>(EMPTY);
  const [bio, setBio] = useState('');
  const [link, setLink] = useState('');
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('profile');
  const [ideas, setIdeas] = useState<string[]>(['', '', '']);
  const [name, setName] = useState('');
  const first = (profile?.full_name ?? '').trim().split(/\s+/)[0] || 'Sam';
  /** A picture picked on this visit, shown at once and uploaded on Save. */
  const [picked, setPicked] = useState<{ uri: string; mimeType: string | null } | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  /** The picture's width over height, once known. */
  const [aspect, setAspect] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!companyId) return;
    let live = true;
    void (async () => {
      try {
        const saved = await getAccountTemplate(companyId);
        const url = saved?.exampleScreenshotPath ? await signedVerificationUrl(saved.exampleScreenshotPath).catch(() => null) : null;
        if (!live) return;
        if (saved) {
          setTemplate(saved);
          setBio(saved.instagramBio || saved.tiktokBio);
          setLink(saved.instagramLink);
          setIdeas([0, 1, 2].map((n) => saved.usernameIdeas[n] ?? ''));
          setName(saved.displayName);
          setShot(url);
        }
      } catch {
        if (live) toast.error("Couldn't load the template");
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [companyId]);

  const image = picked?.uri ?? shot;
  useEffect(() => {
    if (!image) return;
    let live = true;
    Image.getSize(
      image,
      (w, h) => {
        if (live && w > 0 && h > 0) setAspect(w / h);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [image]);

  const pick = async () => {
    // A focused field takes the keyboard back when the picker closes.
    Keyboard.dismiss();
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
    const asset = result.canceled ? null : result.assets[0];
    if (asset) setPicked({ uri: asset.uri, mimeType: asset.mimeType ?? null });
  };

  const paste = async () => {
    const got = (await Clipboard.getStringAsync().catch(() => '')).trim();
    if (got) setLink(got);
  };

  const save = async () => {
    if (!companyId) return;
    Keyboard.dismiss();
    setBusy(true);
    try {
      const path = picked ? await uploadTemplateAsset(companyId, 'example-screenshot', picked.uri, picked.mimeType) : template.exampleScreenshotPath;
      // One bio for both apps.
      await saveAccountTemplate(companyId, { ...template, instagramBio: bio.trim(), tiktokBio: bio.trim(), instagramLink: link.trim(), exampleScreenshotPath: path, usernameIdeas: ideas, displayName: name });
      // Finished by this person: the step stays on their Onboarding list, checked. A later edit to a finished template is not that.
      if (profile && !accountTemplateDone(template)) await markTemplateSaved(profile.id, companyId).catch(() => undefined);
      toast.success('Saved');
      goBack();
    } catch (e) {
      console.warn('account template save failed', e);
      toast.error("Couldn't save. Try again.");
      setBusy(false);
    }
  };

  const changed = picked !== null || bio.trim() !== (template.instagramBio || template.tiktokBio) || link.trim() !== template.instagramLink || !same(ideas, template.usernameIdeas) || name.trim() !== template.displayName.trim();
  const box = image && aspect ? Math.min(BOX_WIDEST, Math.max(BOX, aspect)) : BOX;

  return (
    <Screen back={goBack} title="Account template" footer={canEdit && !loading ? <Button label={busy ? 'Saving' : 'Save'} disabled={busy || !changed} onPress={() => void save()} /> : undefined}>
      <Stack.Screen options={{ headerShown: false }} />
      {loading ? (
        <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
          <Skeleton h={96} />
          <Skeleton h={52} />
          <Skeleton h={220} />
        </View>
      ) : (
        // A tap off the fields puts the keyboard away: the bio has no Done key.
        <Pressable accessible={false} onPress={Keyboard.dismiss} style={{ flex: 1, paddingHorizontal: 20, paddingTop: 8 }}>
          <Seg options={TABS} value={tab} onChange={setTab} style={{ marginBottom: 18 }} />
          {tab === 'names' ? (
            <>
              <Label style={{ marginBottom: 8 }}>Usernames</Label>
              {ideas.map((idea, n) => (
                <View key={n}>
                  <Field value={idea} onChange={(v) => setIdeas(ideas.map((x, k) => (k === n ? v : x)))} editable={canEdit} placeholder={IDEA_HINTS[n]} autoCapitalize="none" autoCorrect={false} maxLength={30} style={{ marginBottom: 0 }} />
                  <Result>{usernameFromIdea(idea, first) ? `@${usernameFromIdea(idea, first)}` : ''}</Result>
                </View>
              ))}
              <Label style={{ marginTop: 8, marginBottom: 8 }}>Name</Label>
              <Field value={name} onChange={setName} editable={canEdit} placeholder="name | College Recruiting" autoCorrect={false} maxLength={60} style={{ marginBottom: 0 }} />
              <Result>{displayNameFromIdea(name, first)}</Result>
            </>
          ) : (
            <>
              <Label style={{ marginBottom: 8 }}>Bio</Label>
              <Field value={bio} onChange={setBio} multiline editable={canEdit} maxLength={150} style={{ marginBottom: 18 }} />
              <Label style={{ marginBottom: 8 }}>Link in bio</Label>
              <Field
                value={link}
                onChange={setLink}
                editable={canEdit}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                right={
                  canEdit ? (
                    <Press accessibilityRole="button" onPress={() => void paste()} hitSlop={10}>
                      <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.blueDeep }}>Paste</Text>
                    </Press>
                  ) : undefined
                }
                style={{ marginBottom: 18 }}
              />
              <Label style={{ marginBottom: 8 }}>Example account</Label>
              <Press
                accessibilityRole="button"
                accessibilityLabel={image ? 'Change screenshot' : 'Add screenshot'}
                disabled={!canEdit || busy}
                onPress={() => void pick()}
                scaleTo={0.985}
                style={{ width: '100%', aspectRatio: box, borderRadius: radius.card, backgroundColor: color.card, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', ...shadow.card }}
              >
                {image ? (
                  // Pinned to the top: a profile's name, bio and link sit at the top of its screenshot.
                  <Image source={{ uri: image }} style={{ position: 'absolute', top: 0, left: 0, width: '100%', aspectRatio: aspect ?? BOX }} />
                ) : (
                  <View style={{ alignItems: 'center', gap: 10 }}>
                    <View style={{ width: 52, height: 52, borderRadius: radius.pill, backgroundColor: color.blueTint, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="add_photo_alternate" size={26} color={color.blue} />
                    </View>
                    {canEdit ? <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: color.blueDeep }}>Add screenshot</Text> : null}
                  </View>
                )}
              </Press>
            </>
          )}
        </Pressable>
      )}
    </Screen>
  );
}
