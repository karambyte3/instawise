import { Pressable, StyleSheet } from 'react-native';

import { startInstagramLogin } from '@/components/auth/LoginScreen';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

/** Explicit offline state (SPECS §14): online-first, no offline writes. */
export function ConnectionBanner() {
  const { colors } = useTheme();
  const offline = usePlannerStore((s) => s.offline);
  const refresh = usePlannerStore((s) => s.refresh);
  const connection = usePlannerStore((s) => s.connection);
  if (!offline && (connection === 'needs_reconnect' || connection === 'disconnected')) {
    // Token failure blocks publishing until the user reconnects (SPECS §8).
    const text =
      connection === 'needs_reconnect'
        ? 'Instagram access expired. Scheduled posts cannot publish. Tap to reconnect.'
        : 'Instagram is disconnected. Scheduled posts will not publish. Tap to connect.';
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={text}
        onPress={startInstagramLogin}
        style={[styles.banner, { backgroundColor: colors.notification }]}
      >
        <AppText variant="footnote" style={{ color: colors.onMedia }}>
          {text}
        </AppText>
      </Pressable>
    );
  }
  if (!offline) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="No connection. Changes are paused. Tap to retry."
      onPress={refresh}
      style={[styles.banner, { backgroundColor: colors.backgroundSubtler }]}
    >
      <AppText variant="footnote">No connection. Changes are paused. Tap to retry.</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { paddingVertical: spacing.sm, paddingHorizontal: spacing.lg, alignItems: 'center' },
});
