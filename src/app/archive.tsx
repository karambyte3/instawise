import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { notify } from '@/components/common/dialogs';
import { CroppedImage } from '@/components/media/CroppedImage';
import { gridThumbnailRect } from '@/domain/crop';
import { setArchived, thumbnailAssetId } from '@/domain/grid';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { grid, spacing } from '@/theme/tokens';
import { stillSource } from '@/media/resolveSource';

const MAX_WIDTH = 430;

/** Settings > Archive (SPECS §4): virtually archived posts; tap Restore to show them again. */
export default function ArchiveScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const posts = usePlannerStore((s) => s.posts);
  const assets = usePlannerStore((s) => s.assets);
  const variant = usePlannerStore((s) => s.gridVariant);
  const updateGrid = usePlannerStore((s) => s.updateGrid);
  const byId = new Map(posts.map((p) => [p.id, p]));
  const archived = variant.archivedPostIds.map((id) => byId.get(id)).filter((p) => p !== undefined);
  const cellWidth = (width - grid.gap * (grid.columns - 1)) / grid.columns;
  const cellHeight = cellWidth / grid.cellAspectRatio;

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={colors.icon} />
          </Pressable>
          <AppText variant="title3" accessibilityRole="header">
            Archive
          </AppText>
          <View style={styles.side} />
        </View>
        <AppText variant="footnote" color="textSubtle" style={styles.hint}>
          Archived posts are hidden from this preview only. Scheduled posts still publish.
        </AppText>
        <ScrollView>
          {archived.length === 0 ? (
            <AppText color="textSubtle" style={styles.hint}>
              No archived posts.
            </AppText>
          ) : (
            <View style={[styles.grid, { gap: grid.gap }]}>
              {archived.map((post) => {
                const asset = assets[thumbnailAssetId(post) ?? ''];
                return (
                  <View key={post.id} style={{ width: cellWidth }}>
                    <View style={{ width: cellWidth, height: cellHeight, backgroundColor: colors.gridPlaceholder }}>
                      {asset ? (
                        <CroppedImage source={stillSource(asset)} rect={gridThumbnailRect(post, asset)} width={cellWidth} height={cellHeight} />
                      ) : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        updateGrid(setArchived(variant, post.id, false)).catch((e) =>
                          notify('Could not save', e instanceof Error ? e.message : String(e)),
                        )
                      }
                      style={styles.restore}
                    >
                      <AppText variant="bodyStrong" color="textTag">
                        Restore
                      </AppText>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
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
  hint: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  restore: { alignItems: 'center', paddingVertical: spacing.sm },
});
