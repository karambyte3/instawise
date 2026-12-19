import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PostView } from '@/components/post/PostView';
import { PublishStatus } from '@/components/post/PublishStatus';
import { PostActionsSheet } from '@/components/profile/PostActionsSheet';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

const MAX_WIDTH = 430;

/** View post (SPECS §4 context menu "View post"); planned posts can be edited from here. */
export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const post = usePlannerStore((s) => s.posts.find((p) => p.id === id));
  const assets = usePlannerStore((s) => s.assets);
  const profile = usePlannerStore((s) => s.profile);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={colors.icon} />
          </Pressable>
          <AppText variant="title3">{post?.origin === 'planned' ? 'Planned post' : 'Post'}</AppText>
          {post?.origin === 'planned' && post.status !== 'removed' && post.status !== 'publishing' && post.status !== 'published' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/post/edit', params: { id: post.id } })}
              hitSlop={8}
            >
              <AppText variant="bodyStrong" color="textTag">
                Edit
              </AppText>
            </Pressable>
          ) : (
            <View style={styles.side} />
          )}
        </View>
        {post ? (
          <Pressable accessibilityRole="button" onPress={() => setMenuOpen(true)} style={styles.more}>
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.icon} />
            <AppText variant="bodyStrong">More options</AppText>
          </Pressable>
        ) : null}
        <ScrollView>
          {post ? (
            <>
              <PublishStatus post={post} />
              <PostView post={post} assets={assets} profile={profile} width={width} />
            </>
          ) : (
            <AppText style={styles.missing}>This post no longer exists.</AppText>
          )}
        </ScrollView>
      </View>
      <PostActionsSheet post={menuOpen && post ? post : null} onClose={() => setMenuOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  more: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  header: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  side: { width: 28 },
  missing: { padding: spacing.lg },
});
