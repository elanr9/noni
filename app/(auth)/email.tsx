import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Field, Icon, Press } from '../../components/v2';
import { routeAfterSignIn } from '../../lib/auth-session';
import { supabase } from '../../lib/supabase';
import { color } from '../../theme/v2';

/**
 * Email and password sign in. Accounts get a password only when Noni sets
 * one (the App Review demo accounts); everyone else uses Apple or Google.
 */
export default function EmailSignInScreen() {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = email.trim().length > 3 && password.length > 0 && !busy;

  async function signIn() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const { error: failed } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (failed) throw failed;
      await routeAfterSignIn();
    } catch {
      setError('Wrong email or password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: color.bg }}>
      <View style={{ paddingTop: insets.top, height: insets.top + 52, justifyContent: 'center', paddingLeft: 4 }}>
        <Press accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(auth)/login'))} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="chevron_left" size={32} color={color.ink} />
        </Press>
      </View>

      <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 12 }}>
        <Text style={{ fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.6, color: color.ink, marginBottom: 20 }}>Sign in</Text>
        <Field
          value={email}
          onChange={setEmail}
          placeholder="Email"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
          returnKeyType="next"
        />
        <Field
          value={password}
          onChange={setPassword}
          placeholder="Password"
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => void signIn()}
        />
        {error ? <Text style={{ fontSize: 14, lineHeight: 19, color: color.pink, marginBottom: 12 }}>{error}</Text> : null}
        <View style={{ flexDirection: 'row' }}>
          <Button label={busy ? 'Signing in' : 'Sign in'} disabled={!ready} onPress={() => void signIn()} />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
