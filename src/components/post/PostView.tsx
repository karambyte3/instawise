import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { CroppedImage } from '@/components/media/CroppedImage';
import { feedAspectFor, feedRectFor, FEED_ASPECT_RATIOS, FULL_RECT, imageLayoutForCrop } from '@/domain/crop';
import type { CropRect, FeedAspect, MediaAsset, Post, Profile } from '@/domain/types';
import { imageSource, resolveRef, stillSource } from '@/media/resolveSource';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

/** Reels are shown full-height 9:16, as in the Reels viewer. */
const REEL_ASPECT = 9 / 16;

function videoUri(asset: MediaAsset): string | null {
  const uri = resolveRef(asset.ref);
  return typeof uri === 'string' ? uri : null;
}

/** Carousel video slide, cropped like an image (feed crop). */
function CroppedVideo({ asset, rect, width, height }: { asset: MediaAsset; rect: CropRect; width: number; height: number }) {
  const player = useVideoPlayer(videoUri(asset), (p) => {
    p.loop = true;
    p.muted = true;
  });
  const layout = imageLayoutForCrop(rect, { width, height });
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <VideoView player={player} style={[styles.abs, layout]} contentFit="fill" nativeControls={false} />
    </View>
  );
}

function ReelVideo({ asset, width, height }: { asset: MediaAsset; width: number; height: number }) {
  const player = useVideoPlayer(videoUri(asset), (p) => {
    p.loop = true;
  });
  return <VideoView player={player} style={{ width, height }} contentFit="cover" nativeControls />;
}

function MediaItem({
  post,
  asset,
  aspect,
  width,
  height,
}: {
  post: Post;
  asset: MediaAsset;
  aspect: FeedAspect;
  width: number;
  height: number;
}) {
  if (asset.kind === 'video') {
    return post.kind === 'reel' ? (
      <ReelVideo asset={asset} width={width} height={height} />
    ) : (
      <CroppedVideo asset={asset} rect={feedRectFor(post, asset, aspect)} width={width} height={height} />
    );
  }
  const rect = post.kind === 'reel' ? FULL_RECT : feedRectFor(post, asset, aspect);
  return <CroppedImage source={stillSource(asset)} rect={rect} width={width} height={height} />;
}

function formatSchedule(post: Post): string | null {
  if (!post.scheduledAt) return post.origin === 'planned' ? 'No date' : null;
  const fmt = (timeZone?: string) =>
    new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone,
    }).format(new Date(post.scheduledAt!));
  try {
    const own = fmt(post.timezone);
    const local = fmt();
    // OQ-6: time in the post's own timezone, local time as a hint when it differs.
    return own === local ? own : `${own} (${post.timezone}) · ${local} local`;
  } catch {
    return post.scheduledAt;
  }
}

interface PostViewProps {
  post: Post;
  assets: Record<string, MediaAsset>;
  profile: Profile;
  width: number;
}

/** Full post presentation, as in the Instagram feed (SPECS §5 "full post preview"). */
export function PostView({ post, assets, profile, width }: PostViewProps) {
  const { colors } = useTheme();
  const [page, setPage] = useState(0);
  const items = post.mediaIds.map((id) => assets[id]).filter((a): a is MediaAsset => a !== undefined);
  const feedAspect = feedAspectFor(post, items[0]);
  const height = width / (post.kind === 'reel' ? REEL_ASPECT : FEED_ASPECT_RATIOS[feedAspect]);
  const avatar = profile.avatarAssetId ? assets[profile.avatarAssetId] : undefined;
  const schedule = formatSchedule(post);
  const tags = post.hashtags?.map((t) => `#${t}`).join(' ');

  return (
    <View>
      <View style={styles.header}>
        <Image
          source={imageSource(stillSource(avatar))}
          style={[styles.avatar, { backgroundColor: colors.backgroundSubtler }]}
        />
        <View style={styles.headerText}>
          <AppText variant="bodyStrong">{profile.username}</AppText>
          {post.location ? <AppText variant="footnote">{post.location}</AppText> : null}
        </View>
      </View>

      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={{ width, height }}
        onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        scrollEventThrottle={64}
      >
        {items.map((asset) => (
          <View key={asset.id} style={{ width, height, backgroundColor: colors.gridPlaceholder }}>
            <MediaItem post={post} asset={asset} aspect={feedAspect} width={width} height={height} />
          </View>
        ))}
      </ScrollView>

      <View style={styles.actions}>
        <View style={styles.actionIcons}>
          {(['heart-outline', 'chat-outline', 'send-outline'] as const).map((icon) => (
            <MaterialCommunityIcons key={icon} name={icon} size={24} color={colors.icon} />
          ))}
        </View>
        {items.length > 1 ? (
          <View style={styles.dots}>
            {items.map((a, i) => (
              <View
                key={a.id}
                style={[styles.dot, { backgroundColor: i === page ? colors.textTag : colors.borderSubtler }]}
              />
            ))}
          </View>
        ) : null}
        <View style={[styles.actionIcons, styles.right]}>
          <MaterialCommunityIcons name="bookmark-outline" size={24} color={colors.icon} />
        </View>
      </View>

      <View style={styles.caption}>
        {post.caption || tags ? (
          <AppText selectable>
            <AppText variant="bodyStrong">{profile.username} </AppText>
            {post.caption}
            {tags ? <AppText color="textTag">{post.caption ? `\n${tags}` : tags}</AppText> : null}
          </AppText>
        ) : null}
        {schedule ? (
          <View style={[styles.scheduleTag, { backgroundColor: colors.backgroundSubtler }]}>
            <MaterialCommunityIcons
              name={post.scheduledAt ? 'clock-outline' : 'calendar-blank'}
              size={14}
              color={colors.iconSubtle}
            />
            <AppText variant="footnote" color="textSubtle">
              {schedule}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: 'absolute' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  avatar: { width: 32, height: 32, borderRadius: radius.full },
  headerText: { flex: 1 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  actionIcons: { flexDirection: 'row', gap: spacing.lg, minWidth: 96 },
  right: { justifyContent: 'flex-end' },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  caption: { paddingHorizontal: spacing.md, gap: spacing.sm },
  scheduleTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
  },
});
