// The sheet that comes up on Apply, and on Sign the agreement after an invite:
// the company, the contract one tap away, and a box to sign in. Signing is the
// application. Nothing in it scrolls, so a finger drawing a signature never
// moves the sheet. The contract is read in the same sheet and Back returns to
// the signature as it was left.
import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View, useWindowDimensions, type TextInputInstance } from 'react-native';

import { useKeyboardHeight } from '../../../lib/keyboard';
import { isFullName } from '../../../lib/marketplace';
import { color, radius, text } from '../../../theme/v2';
import { Button, Icon, Press, Sheet } from '../../v2';
import { ContractText } from '../parts';
import { SignaturePad, isDrawn } from '../SignaturePad';
import { BrandButton } from './BrandButton';
import { LogoTile } from './LogoTile';

const PAD_H = 132;

export function SignDeal({
  open,
  onClose,
  company,
  contractTitle,
  contractBody,
  applying,
  defaultName,
  busy,
  error,
  onSubmit,
  initialContract = false,
}: {
  open: boolean;
  onClose: () => void;
  company: { id: string; name: string; logoPath: string | null; brandColor: string | null };
  contractTitle: string;
  contractBody: string;
  /** Signing sends an application (true), or takes up an invite or a yes (false). */
  applying: boolean;
  /** The name on the account, printed under the signature. */
  defaultName: string;
  busy: boolean;
  error: string | null;
  onSubmit: (signedName: string, signature: string) => void;
  /** Start on the contract (dev preview). */
  initialContract?: boolean;
}) {
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const [name, setName] = useState(defaultName);
  // The name on file can arrive after the sheet is up: it fills in until the creator has typed their own.
  // (The page used to be rebuilt for this, which took the open sheet down and it never came back.)
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current && defaultName) setName(defaultName);
  }, [defaultName]);
  const [signature, setSignature] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [reading, setReading] = useState(initialContract);

  const [hint, setHint] = useState<string | null>(null);
  const nameBox = useRef<TextInputInstance>(null);

  // Sign is never a dead button: a tap with something missing says what, and a short name opens the keys on it.
  // An account under a first name only ("Trav") left Sign greyed out with nothing to say why.
  const submit = () => {
    if (busy) return;
    if (!isDrawn(signature)) return setHint('Draw your signature in the box');
    if (!isFullName(name)) {
      setHint('Type your first and last name');
      nameBox.current?.focus();
      return;
    }
    setHint(null);
    onSubmit(name.trim().replace(/\s+/g, ' '), signature);
  };
  // With the keys up only the signature and the name stay, so the sheet still fits above them.
  const typing = keyboard > 0;

  return (
    <Sheet
      fixed
      open={open}
      onClose={onClose}
      footer={
        reading ? (
          <Button variant="quiet" label="Back" onPress={() => setReading(false)} />
        ) : (
          <BrandButton brand={company.brandColor} label={applying ? (busy ? 'Submitting' : 'Submit application') : busy ? 'Signing' : 'Sign'} disabled={busy} onPress={submit} />
        )
      }
    >
      {reading ? (
        <View>
          <Text style={[text.card, { fontSize: 24, lineHeight: 30, marginBottom: 12 }]}>{contractTitle || 'Creator agreement'}</Text>
          <ScrollView showsVerticalScrollIndicator={false} style={{ height: Math.round(height * 0.52) }}>
            <ContractText body={contractBody} />
          </ScrollView>
        </View>
      ) : (
        <View>
          {typing ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16 }}>
              <LogoTile name={company.name} logoPath={company.logoPath} brandColor={company.brandColor} companyId={company.id} size={64} />
              <Press accessibilityRole="button" accessibilityLabel="View contract" onPress={() => setReading(true)} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingLeft: 12, paddingRight: 16, borderRadius: radius.pill, backgroundColor: color.grey1 }}>
                <Icon name="description" size={18} color={color.ink} />
                <Text style={{ fontSize: 15, fontWeight: '700', color: color.ink }}>View contract</Text>
              </Press>
            </View>
          )}
          <Text style={{ fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.5, color: color.ink }}>Sign deal</Text>
          {typing ? null : (
            <Text style={{ marginTop: 6, fontSize: 16, lineHeight: 22, fontWeight: '500', color: color.grey4 }}>
              {applying ? `Signing sends your application to ${company.name}. The deal starts when they accept.` : `Signing starts your deal with ${company.name}.`}
            </Text>
          )}

          {/* The signature block as it sits on paper: the X, the line to sign on, the name printed under it. */}
          <View style={{ marginTop: 16, borderRadius: 20, borderWidth: 2, borderColor: color.ink, overflow: 'hidden' }}>
            <View>
              <View pointerEvents="none" style={{ position: 'absolute', left: 20, right: 20, bottom: 30, borderBottomWidth: 1.5, borderStyle: 'dashed', borderColor: color.grey3 }} />
              <Text pointerEvents="none" allowFontScaling={false} style={{ position: 'absolute', left: 20, bottom: 36, fontSize: 24, lineHeight: 28, fontWeight: '700', color: color.ink }}>
                ×
              </Text>
              {signature || drawing ? null : (
                <Text pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 38, textAlign: 'center', fontSize: 18, fontWeight: '700', color: color.grey3 }}>
                  Sign here
                </Text>
              )}
              <SignaturePad bare height={PAD_H} value={signature} onChange={setSignature} onDrawing={(d) => {
                  setDrawing(d);
                  if (d) setHint(null);
                }}
              />
              {signature && !drawing ? (
                <Press accessibilityRole="button" accessibilityLabel="Clear signature" onPress={() => setSignature('')} hitSlop={8} style={{ position: 'absolute', top: 10, right: 10, height: 30, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: color.grey1, justifyContent: 'center' }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>Clear</Text>
                </Press>
              ) : null}
            </View>
            <TextInput
              ref={nameBox}
              value={name}
              onChangeText={(v) => {
                typed.current = true;
                setName(v);
                setHint(null);
              }}
              returnKeyType="done"
              placeholder="Your full legal name"
              placeholderTextColor={color.grey3}
              accessibilityLabel="Your full legal name"
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={80}
              style={{ height: 46, paddingHorizontal: 20, margin: 0, borderTopWidth: 1, borderTopColor: color.grey1, fontSize: 16, fontWeight: '700', color: color.ink }}
            />
          </View>
          {hint || error ? <Text style={[text.body, { color: color.pink, marginTop: 10 }]}>{hint || error}</Text> : null}
        </View>
      )}
    </Sheet>
  );
}
