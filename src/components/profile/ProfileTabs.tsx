import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

export type ProfileTab = 'posts' | 'reels' | 'tagged';

const TABS: { key: ProfileTab; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string }[] = [
  { key: 'posts', icon: 'grid', label: 'Posts' },
  { key: 'reels', icon: 'play-box-outline', label: 'Reels' },
  { key: 'tagged', icon: 'account-box-outline', label: 'Tagged' },
];

export function ProfileTabs({ active, onChange }: { active: ProfileTab; onChange: (t: ProfileTab) => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      {TABS.map((t) => {
        const isActive = t.key === active;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            accessibilityRole="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: isActive }}
            style={[styles.tab, { borderBottomColor: isActive ? colors.text : 'transparent' }]}
          >
            <MaterialCommunityIcons name={t.icon} size={26} color={isActive ? colors.icon : colors.iconSubtle} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  tab: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 1,
  },
});
