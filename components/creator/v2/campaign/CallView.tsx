// Book the call with the Noni team: the team's Calendly, right on the screen.
// Booking a time swaps it for a Call booked! moment with confetti.
import { useMemo } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { useAuth } from '../../../../lib/auth';
import { color, space } from '../../../../theme/v2';
import { Screen } from '../../../v2';
import { DoneScreen } from './DoneScreen';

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

  if (booked) return <DoneScreen title="Call booked!" onDone={onDone} />;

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
});
