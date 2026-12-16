import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/common/Button';
import { DEV_LOGIN } from '@/config/api';
import brand from '@/config/brand.json';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

/**
 * Sign-in (SPECS §1: Instagram login is mandatory). Instagram OAuth arrives in Phase 2; until
 * then only the development fixture login works, and only in builds that enable it (OQ-21).
 */
export function LoginScreen() {
  const { colors } = useTheme();
  const devLogin = usePlannerStore((s) => s.devLogin);
  const startupError = usePlannerStore((s) => s.error);
  const [fixture, setFixture] = useState('demo');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

        <Button label="Continue with Instagram" primary disabled accessibilityHint="Not available yet" />
        <AppText variant="footnote" color="textSubtle" style={styles.center}>
          Instagram sign-in is not available yet. A Creator or Business account will be required.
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
