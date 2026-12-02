// Book the call with the Noni team: the team's Calendly, right on the screen.
// Booking a time swaps it for a Call booked! moment with confetti.
import { useEffect, useMemo } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useAuth } from '../../../../lib/auth';
import { briefs, color, radius, space } from '../../../../theme/v2';
import { Button, Icon, Screen } from '../../../v2';

const OUT = Easing.out(Easing.cubic);
// Blue in place of white, which a white screen would hide.
const CONFETTI = briefs.confetti.map((c) => (c === '#FFFFFF' ? color.blue : c));

function Piece({ i }: { i: number }) {
  const t = useSharedValue(0);
  const dx = (((i * 53) % 200) - 100) * 1.7;
  const dy = (-140 - ((i * 29) % 180)) * 1.5;
  const rot = (i * 97) % 720;
  useEffect(() => {
    t.set(withDelay(260 + (i % 2 ? 480 : 0) + (i % 6) * 40, withTiming(1, { duration: 1800, easing: Easing.bezier(0.2, 0.8, 0.3, 1) })));
  }, [t, i]);
  const a = useAnimatedStyle(() => ({ opacity: t.get() === 0 ? 0 : 1 - t.get(), transform: [{ translateX: dx * t.get() }, { translateY: dy * t.get() }, { rotate: `${rot * t.get()}deg` }] }));
  const size = i % 3 ? 8 : 12;
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: `${6 + ((i * 37) % 88)}%`, top: '42%', width: size, height: size, borderRadius: i % 2 ? 999 : 2, backgroundColor: CONFETTI[i % 5] }, a]} />;
}

/** The call is booked: a green check and the title rise in, confetti goes off, one button. */
function Booked({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const show = useSharedValue(0);
  useEffect(() => {
    show.set(withDelay(80, withTiming(1, { duration: 420, easing: OUT })));
  }, [show]);
  const rise = useAnimatedStyle(() => ({ opacity: show.get(), transform: [{ translateY: 14 * (1 - show.get()) }] }));
  return (
    <View style={{ flex: 1, backgroundColor: color.card, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 20) + 8, overflow: 'hidden' }}>
      <Animated.View style={[styles.center, rise]}>
        <View style={styles.check}>
          <Icon name="check" size={52} weight={700} color={color.white} />
        </View>
        <Text style={styles.title}>Call booked!</Text>
      </Animated.View>
      {Array.from({ length: 48 }, (_, i) => (
        <Piece key={i} i={i} />
      ))}
      <Animated.View style={[{ flexDirection: 'row', paddingHorizontal: 20 }, rise]}>
        <Button label="Done" onPress={onDone} style={{ borderRadius: radius.pill }} />
      </Animated.View>
    </View>
  );
}

export type CallState = 'todo' | 'booked';

/** The founders' Calendly (same link the website uses). */
export const CALENDLY_URL = 'https://calendly.com/founders-usenoni/30min';

/** The Calendly page in embed mode, filled in with who is booking. */
export function calendlyUrl(who: { name?: string; email?: string }): string {
  const u = new URL(CALENDLY_URL);
  u.searchParams.set('embed_domain', 'usenoni.app');
  u.searchParams.set('embed_type', 'Inline');
  u.searchParams.set('hide_gdpr_banner', '1');
  u.searchParams.set('hide_event_type_details', '1');
  u.searchParams.set('hide_landing_page_details', '1');
  u.searchParams.set('primary_color', color.blue.replace('#', ''));
  if (who.name) u.searchParams.set('name', who.name);
  if (who.email) u.searchParams.set('email', who.email);
  return u.toString();
}

/** The Calendly link for whoever is signed in. */
export function useCalendlyUrl(): string {
  const { profile, session } = useAuth();
  const name = profile?.full_name?.trim();
  const email = session?.user.email;
  return useMemo(() => calendlyUrl({ name, email }), [name, email]);
}

/**
 * Calendly loaded out of sight on the screens that offer the call, so the web
 * view has started and Calendly's files are cached by the time Book a call opens.
 */
export function CalendlyPreload() {
  const url = useCalendlyUrl();
  if (Platform.OS === 'web') return null;
  return (
    <View pointerEvents="none" style={styles.preload}>
      <WebView source={{ uri: url }} style={{ flex: 1 }} />
    </View>
  );
}

// In embed mode Calendly posts calendly.event_scheduled to its parent, which is
// the page itself here. The confirmation path is the fallback signal.
const LISTEN = `
(function () {
  var sent = false;
  function done() { if (sent) return; sent = true; window.ReactNativeWebView.postMessage('booked'); }
  window.addEventListener('message', function (e) {
    var d = e && e.data;
    if (d && d.event === 'calendly.event_scheduled') done();
  });
  setInterval(function () { if (/\\/invitees\\//.test(location.pathname)) done(); }, 500);
})();
true;
`;

export function CallView({ state, url, onBooked, onDone }: { state: CallState; url: string; onBooked: () => void; onDone: () => void }) {
  const booked = state === 'booked';
  const onMessage = (e: WebViewMessageEvent) => {
    if (e.nativeEvent.data === 'booked') onBooked();
  };

  if (booked) return <Booked onDone={onDone} />;

  return (
    <Screen back title="Book a call" white>
      <WebView
        source={{ uri: url }}
        injectedJavaScript={LISTEN}
        onMessage={onMessage}
        startInLoadingState
        renderLoading={() => (
          <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: color.card }]}>
            <ActivityIndicator color={color.blue} />
          </View>
        )}
        style={{ flex: 1, backgroundColor: color.card }}
        bounces={false}
        decelerationRate="normal"
        allowsBackForwardNavigationGestures={false}
        setSupportMultipleWindows={false}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  preload: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.screen, paddingBottom: 24 },
  check: { width: 112, height: 112, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: 32, fontSize: 34, lineHeight: 40, fontWeight: '800', letterSpacing: -0.7, color: color.ink, textAlign: 'center' },
});
