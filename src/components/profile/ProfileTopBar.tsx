import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

export function ProfileTopBar({ username, onNewPost, onMenu }: { username: string; onNewPost?: () => void; onMenu?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.bar}>
      <Pressable accessibilityLabel="New post" accessibilityRole="button" onPress={onNewPost} hitSlop={8} style={styles.side}>
        <Ionicons name="add" size={30} color={colors.icon} />
      </Pressable>
      <View style={styles.title}>
        <AppText variant="title1" numberOfLines={1}>
          {username}
        </AppText>
        <Ionicons name="chevron-down" size={16} color={colors.icon} />
      </View>
      <Pressable accessibilityLabel="Menu" accessibilityRole="button" onPress={onMenu} hitSlop={8} style={[styles.side, styles.right]}>
        <Ionicons name="menu" size={28} color={colors.icon} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  side: { width: 44 },
  right: { alignItems: 'flex-end' },
  title: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
});
