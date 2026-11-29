import { Linking } from 'react-native';
import { create } from 'zustand';

/** Public support inbox for Noni. */
export const SUPPORT_EMAIL = 'founders@usenoni.app';

/** Public support SMS number for Noni (US). */
export const SUPPORT_PHONE = '5613995015';
export const SUPPORT_PHONE_E164 = '+15613995015';
export const SUPPORT_PHONE_SHOWN = '(561) 399-5015';

export async function openSupportEmail(subject?: string): Promise<void> {
  const query = subject
    ? `?subject=${encodeURIComponent(subject)}`
    : '';
  await Linking.openURL(`mailto:${SUPPORT_EMAIL}${query}`);
}

export async function openSupportText(body?: string): Promise<void> {
  const query = body ? `?body=${encodeURIComponent(body)}` : '';
  await Linking.openURL(`sms:${SUPPORT_PHONE_E164}${query}`);
}

/** The support sheet: open with what the email and the text should start with. */
export const useSupportSheet = create<{ ask: { subject: string; name: string } | null; close: () => void }>((set) => ({
  ask: null,
  close: () => set({ ask: null }),
}));

/** Opens the support sheet (SupportSheet, mounted once at the root). */
export function contactSupport(subject = 'Noni support', userName?: string | null): void {
  useSupportSheet.setState({ ask: { subject, name: userName?.trim() || 'a Noni user' } });
}
