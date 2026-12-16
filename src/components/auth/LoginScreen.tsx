import { useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/common/Button';
import { DEV_LOGIN, INSTAGRAM_LOGIN_URL } from '@/config/api';
import brand from '@/config/brand.json';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

/** Reasons the API sends back in `?login=` after the Meta login (server/src/instagram/oauth.controller.ts). */
const LOGIN_MESSAGES: Record<string, string> = {
  cancelled: 'Sign-in was cancelled.',
  no_instagram_account:
    'No Instagram account was shared. Make sure your account is a Creator or Business account, select it in the Meta sign-in window, then try again.',
  invalid_state: 'The sign-in link expired. Please try again.',
  not_configured: 'Instagram sign-in is not set up on this server yet.',
  error: 'Instagram sign-in did not work. Please try again.',
};

/** Reads and clears `?login=` from the address bar (web), so a reload does not repeat it. */
export function takeLoginResult(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  const reason = url.searchParams.get('login');
  if (!reason) return null;
  url.searchParams.delete('login');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  return LOGIN_MESSAGES[reason] ?? LOGIN_MESSAGES.error!;
}

/** Full-page redirect to the Meta login for Instagram (also used to reconnect). */
export function startInstagramLogin() {
  if (Platform.OS === 'web') window.location.assign(INSTAGRAM_LOGIN_URL);
  else void Linking.openURL(INSTAGRAM_LOGIN_URL);
}

/**
 * Sign-in (SPECS §1: Instagram login is mandatory; Creator or Business accounts only). The
 * development fixture login appears only in builds that enable it (OQ-21).
 */
export function LoginScreen() {
  const { colors } = useTheme();
  const devLogin = usePlannerStore((s) => s.devLogin);
  const startupError = usePlannerStore((s) => s.error);
  const [fixture, setFixture] = useState('demo');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  useEffect(() => {
    const result = takeLoginResult();
    if (result) setError(result);
  }, []);

  const signInDev = async () => {
    setBusy(true);
    setError(null);
    try {
      await devLogin(fixture.trim().toLowerCase());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.column}>
        <AppText variant="title1" style={styles.title} accessibilityRole="header">
          {brand.displayName}
        </AppText>
        <AppText color="textSubtle" style={styles.center}>
          Plan your grid, then publish on time.
        </AppText>

        <Button
          label="Continue with Instagram"
          primary
          busy={redirecting}
          onPress={() => {
            setRedirecting(true);
            startInstagramLogin();
          }}
          accessibilityHint="Opens Instagram to sign in"
        />
        <AppText variant="footnote" color="textSubtle" style={styles.center}>
          Requires an Instagram Creator or Business account. Your password is entered on Instagram, never here.
        </AppText>

        {DEV_LOGIN ? (
          <View style={[styles.dev, { borderColor: colors.borderSubtler }]}>
            <AppText variant="bodyStrong">Development sign-in</AppText>
            <AppText variant="footnote" color="textSubtle">
              Demo data only. Each name is a separate test user.
            </AppText>
            <TextInput
              value={fixture}
              onChangeText={setFixture}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Demo user name"
              onSubmitEditing={signInDev}
              style={[styles.input, { color: colors.text, backgroundColor: colors.backgroundSubtler }]}
            />
            <Button label="Sign in as demo user" onPress={signInDev} busy={busy} disabled={!/^[a-z0-9-]{1,32}$/.test(fixture.trim().toLowerCase())} />
          </View>
        ) : null}

        {error || startupError ? (
          <AppText color="notification" style={styles.center} accessibilityLiveRegion="polite">
            {error ?? startupError}
          </AppText>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  column: { width: '100%', maxWidth: 360, padding: spacing.lg, gap: spacing.md },
  title: { textAlign: 'center', fontSize: 32, lineHeight: 40 },
  center: { textAlign: 'center' },
  dev: { marginTop: spacing.xl, padding: spacing.lg, gap: spacing.sm, borderWidth: 1, borderRadius: radius.md },
  input: { height: 44, borderRadius: radius.sm, paddingHorizontal: spacing.md, fontSize: 15 },
});
