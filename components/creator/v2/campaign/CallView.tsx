// Book the call with the Noni team: the team's Calendly, right on the screen.
// Booking a time turns the screen green.
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { color, radius, space } from '../../../../theme/v2';
import { Button, Icon, Screen } from '../../../v2';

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

  if (booked) {
    return (
      <Screen back footer={<Button label="Done" onPress={onDone} />}>
        <Animated.View entering={FadeIn.duration(220)} style={styles.center}>
          <View style={styles.check}>
            <Icon name="check" size={48} weight={700} color={color.white} />
          </View>
          <Text style={styles.title}>{"You're booked"}</Text>
        </Animated.View>
      </Screen>
    );
  }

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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.screen, paddingBottom: 24 },
  check: { width: 104, height: 104, borderRadius: radius.pill, backgroundColor: color.green, alignItems: 'center', justifyContent: 'center' },
  title: { marginTop: 28, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.7, color: color.ink, textAlign: 'center' },
});
