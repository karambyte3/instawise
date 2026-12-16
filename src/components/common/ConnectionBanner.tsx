import { Pressable, StyleSheet } from 'react-native';

import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

/** Explicit offline state (SPECS §14): online-first, no offline writes. */
export function ConnectionBanner() {
  const { colors } = useTheme();
  const offline = usePlannerStore((s) => s.offline);
  const refresh = usePlannerStore((s) => s.refresh);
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
