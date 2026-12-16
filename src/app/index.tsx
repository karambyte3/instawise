import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyTab } from '@/components/profile/EmptyTab';
import { Highlights } from '@/components/profile/Highlights';
import { PostGrid } from '@/components/profile/PostGrid';
import { ProfileHeader } from '@/components/profile/ProfileHeader';
import { ProfileTabs, type ProfileTab } from '@/components/profile/ProfileTabs';
import { ProfileTopBar } from '@/components/profile/ProfileTopBar';
import { orderProfileGrid, orderReelsTab } from '@/domain/grid';
import type { Post } from '@/domain/types';
import { usePlannerStore } from '@/store/plannerStore';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

/** Phone-width column so the web preview looks like a phone. */
const MAX_WIDTH = 430;

export default function ProfileScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const [tab, setTab] = useState<ProfileTab>('posts');

  const profile = usePlannerStore((s) => s.profile);
  const highlights = usePlannerStore((s) => s.highlights);
  const posts = usePlannerStore((s) => s.posts);
  const assets = usePlannerStore((s) => s.assets);
  const variant = usePlannerStore((s) => s.gridVariant);

  const gridPosts = useMemo(() => orderProfileGrid(posts, variant), [posts, variant]);
  const reelPosts = useMemo(() => orderReelsTab(posts, variant), [posts, variant]);

  const openPost = (post: Post) => router.push({ pathname: '/post/[id]', params: { id: post.id } });

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <ProfileTopBar username={profile.username} onNewPost={() => router.push('/post/edit')} onMenu={() => router.push('/settings')} />
        <ScrollView showsVerticalScrollIndicator={false}>
          <ProfileHeader
            profile={profile}
            avatar={profile.avatarAssetId ? assets[profile.avatarAssetId] : undefined}
          />
          <View style={styles.highlights}>
            <Highlights highlights={highlights} assets={assets} />
          </View>
          <ProfileTabs active={tab} onChange={setTab} />
          {tab === 'posts' ? (
            <PostGrid
              posts={gridPosts}
              assets={assets}
              pinnedIds={variant.pinnedPostIds}
              width={width}
              onPressPost={openPost}
            />
          ) : null}
          {tab === 'reels' ? (
            reelPosts.length > 0 ? (
              <PostGrid posts={reelPosts} assets={assets} pinnedIds={[]} width={width} onPressPost={openPost} />
            ) : (
              <EmptyTab icon="play-box-outline" title="No reels yet" />
            )
          ) : null}
          {tab === 'tagged' ? (
            <EmptyTab
              icon="account-box-outline"
              title="Photos of you"
              message="Not available from Instagram"
            />
          ) : null}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  highlights: { paddingTop: spacing.lg, paddingBottom: spacing.sm },
});
