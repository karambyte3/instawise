import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/common/Button';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

const MAX_WIDTH = 430;

/** Settings (SPECS §9). First part: account and logout; more sections follow in Phase 3. */
export default function SettingsScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const profile = usePlannerStore((s) => s.profile);
  const logout = usePlannerStore((s) => s.logout);

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={colors.icon} />
          </Pressable>
          <AppText variant="title3" accessibilityRole="header">
            Settings
          </AppText>
          <View style={styles.side} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <AppText variant="footnote" color="textSubtle">
            ACCOUNT
          </AppText>
          <AppText variant="bodyStrong">@{profile.username}</AppText>
          <AppText color="textSubtle">
            {profile.instagramAccountId ? 'Connected to Instagram' : 'Demo account (development only)'}
          </AppText>
          <Button label="Log out" onPress={logout} accessibilityHint="Ends this session on this device. Scheduled posts still publish." />
          <AppText variant="footnote" color="textSubtle">
            Logging out ends this session only. Scheduled posts still publish.
          </AppText>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  side: { width: 28 },
  body: { padding: spacing.lg, gap: spacing.md },
});
