import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';

import { CroppedImage } from '@/components/media/CroppedImage';
import { gridThumbnailRect } from '@/domain/crop';
import { isOnInstagram, thumbnailAssetId } from '@/domain/grid';
import type { MediaAsset, Post } from '@/domain/types';
import { stillSource } from '@/media/resolveSource';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { grid, radius, spacing } from '@/theme/tokens';

function formatScheduled(post: Post) {
  if (!post.scheduledAt) return 'No date';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: post.timezone,
    }).format(new Date(post.scheduledAt));
  } catch {
    return new Date(post.scheduledAt).toISOString().slice(0, 10);
  }
}

/** Marker for a planned post: its date, or its publishing state (SPECS §7). */
function plannedMarker(post: Post): { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; failed?: boolean } {
  if (post.matchState === 'pending') return { icon: 'help-circle-outline', label: 'Confirm match', failed: true };
  if (post.status === 'publishing') return { icon: 'upload', label: 'Publishing' };
  if (post.status === 'failed') return { icon: 'alert-circle-outline', label: 'Failed', failed: true };
  return { icon: post.scheduledAt ? 'clock-outline' : 'calendar-blank', label: formatScheduled(post) };
}

const iconShadow = {
  textShadowColor: 'rgba(0,0,0,0.35)',
  textShadowRadius: 4,
  textShadowOffset: { width: 0, height: 0 },
};

function TypeBadge({ post, pinned, color }: { post: Post; pinned: boolean; color: string }) {
  if (pinned) {
    return (
      <MaterialCommunityIcons name="pin" size={18} color={color} style={[styles.pin, iconShadow]} />
    );
  }
  if (post.kind === 'carousel') {
    return <MaterialCommunityIcons name="checkbox-multiple-blank" size={18} color={color} style={iconShadow} />;
  }
  if (post.kind === 'reel') {
    return <MaterialCommunityIcons name="play-box-outline" size={20} color={color} style={iconShadow} />;
  }
  return null;
}

interface PostGridProps {
  posts: Post[];
  assets: Record<string, MediaAsset>;
  pinnedIds: string[];
  width: number;
  onPressPost?: (post: Post) => void;
  onLongPressPost?: (post: Post) => void;
}

/** Three-column grid with 3:4 center-cropped thumbnails (SPECS §3). */
export function PostGrid({ posts, assets, pinnedIds, width, onPressPost, onLongPressPost }: PostGridProps) {
  const { colors } = useTheme();
  const cellWidth = (width - grid.gap * (grid.columns - 1)) / grid.columns;
  const cellHeight = cellWidth / grid.cellAspectRatio;
  const pinned = new Set(pinnedIds);

  return (
    <View style={[styles.grid, { gap: grid.gap }]}>
      {posts.map((post) => {
        const asset = assets[thumbnailAssetId(post) ?? ''];
        const marker = post.origin === 'planned' && !isOnInstagram(post) ? plannedMarker(post) : null;
        return (
          <Pressable
            key={post.id}
            onPress={onPressPost ? () => onPressPost(post) : undefined}
            onLongPress={onLongPressPost ? () => onLongPressPost(post) : undefined}
            delayLongPress={400}
            accessibilityRole="button"
            accessibilityLabel={marker ? `Planned post, ${marker.label}` : 'Post'}
            accessibilityHint={onLongPressPost ? 'Long press for more options' : undefined}
            style={{ width: cellWidth, height: cellHeight, backgroundColor: colors.gridPlaceholder }}
          >
            {asset ? (
              <CroppedImage
                source={stillSource(asset)}
                rect={gridThumbnailRect(post, asset)}
                width={cellWidth}
                height={cellHeight}
              />
            ) : null}
            <View style={styles.badge}>
              <TypeBadge post={post} pinned={pinned.has(post.id)} color={colors.onMedia} />
            </View>
            {marker ? (
              <View
                style={[
                  styles.plannedTag,
                  { backgroundColor: marker.failed ? colors.notification : colors.overlayScrim },
                ]}
              >
                <MaterialCommunityIcons name={marker.icon} size={10} color={colors.onMedia} />
                <AppText variant="caption1" style={{ color: colors.onMedia }}>
                  {marker.label}
                </AppText>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  badge: { position: 'absolute', top: spacing.s6, right: spacing.s6 },
  pin: { transform: [{ rotate: '45deg' }] },
  plannedTag: {
    position: 'absolute',
    left: spacing.xs,
    bottom: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
});
