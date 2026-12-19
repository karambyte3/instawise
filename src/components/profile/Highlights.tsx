import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Highlight, MediaAsset } from '@/domain/types';
import { imageSource, stillSource } from '@/media/resolveSource';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

const OUTER = 66;
const INNER = 58;

export function Highlights({
  highlights,
  assets,
  onEdit,
}: {
  highlights: Highlight[];
  assets: Record<string, MediaAsset>;
  /** Opens the Highlights editor (virtual only, SPECS §6). */
  onEdit?: () => void;
}) {
  const { colors } = useTheme();
  const sorted = [...highlights].sort((a, b) => a.order - b.order);
  const ring = { borderColor: colors.borderHighlight };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {sorted.map((h) => (
        <Pressable key={h.id} style={styles.item} onPress={onEdit} accessibilityRole="button" accessibilityLabel={`Highlight ${h.title}`}>
          <View style={[styles.ring, ring]}>
            <Image
              source={imageSource(stillSource(h.coverAssetId ? assets[h.coverAssetId] : undefined))}
              style={[styles.cover, { backgroundColor: colors.backgroundSubtler }]}
              contentFit="cover"
            />
          </View>
          <AppText variant="callout" numberOfLines={1} style={styles.title}>
            {h.title}
          </AppText>
        </Pressable>
      ))}
      <Pressable style={styles.item} onPress={onEdit} accessibilityRole="button" accessibilityLabel="New highlight">
        <View style={[styles.ring, ring, styles.newRing]}>
          <Ionicons name="add" size={30} color={colors.icon} />
        </View>
        <AppText variant="callout" style={styles.title}>
          New
        </AppText>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: spacing.md, gap: spacing.lg, paddingVertical: spacing.xs },
  item: { width: OUTER + 6, alignItems: 'center', gap: spacing.xs },
  ring: {
    width: OUTER,
    height: OUTER,
    borderRadius: OUTER / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newRing: {},
  cover: { width: INNER, height: INNER, borderRadius: INNER / 2 },
  title: { textAlign: 'center' },
});
