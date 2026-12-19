import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { confirmAction, notify } from '@/components/common/dialogs';
import { confirmPublishNow } from '@/components/post/PublishStatus';
import { isOnInstagram, MAX_PINNED, setArchived, togglePin } from '@/domain/grid';
import type { Post } from '@/domain/types';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

type Icon = keyof typeof MaterialCommunityIcons.glyphMap;
interface Action {
  key: string;
  label: string;
  icon: Icon;
  destructive?: boolean;
  run: () => void | Promise<void>;
}

const failed = (e: unknown) => notify('Could not save', e instanceof Error ? e.message : String(e));

/**
 * Long-press menu on a grid post (SPECS §4): View post, Reorder grid, Pin/Unpin, Archive;
 * planned posts also Edit, Cancel schedule, Mark as published and Remove from plan.
 * Pins and archive are virtual and never change Instagram.
 */
export function PostActionsSheet({ post, onClose }: { post: Post | null; onClose: () => void }) {
  const { colors } = useTheme();
  const variant = usePlannerStore((s) => s.gridVariant);
  const updateGrid = usePlannerStore((s) => s.updateGrid);
  const removeFromPlan = usePlannerStore((s) => s.removeFromPlan);
  const cancelSchedule = usePlannerStore((s) => s.cancelSchedule);
  const markPublished = usePlannerStore((s) => s.markPublished);
  const publishNow = usePlannerStore((s) => s.publishNow);
  const retryPublish = usePlannerStore((s) => s.retryPublish);
  const connection = usePlannerStore((s) => s.connection);
  if (!post) return null;

  const pinned = variant.pinnedPostIds.includes(post.id);
  const planned = post.origin === 'planned' && !isOnInstagram(post) && post.status !== 'published';
  const locked = post.status === 'publishing';

  const actions: Action[] = [
    { key: 'view', label: 'View post', icon: 'eye-outline', run: () => router.push({ pathname: '/post/[id]', params: { id: post.id } }) },
    { key: 'reorder', label: 'Reorder grid', icon: 'drag', run: () => router.push('/reorder') },
    {
      key: 'pin',
      label: pinned ? 'Unpin' : 'Pin to grid',
      icon: pinned ? 'pin-off-outline' : 'pin-outline',
      run: () => {
        const result = togglePin(variant, post.id);
        if (!result.ok) {
          notify('Unpin a post first', `You can pin up to ${MAX_PINNED} posts, as on Instagram.`);
          return;
        }
        return updateGrid(result.variant).catch(failed);
      },
    },
    {
      key: 'archive',
      label: 'Archive',
      icon: 'archive-outline',
      run: () => updateGrid(setArchived(variant, post.id, true)).catch(failed),
    },
  ];
  if (planned && !locked) {
    actions.push({
      key: 'edit',
      label: 'Edit',
      icon: 'pencil-outline',
      run: () => router.push({ pathname: '/post/edit', params: { id: post.id } }),
    });
    const canPublish = connection === 'connected' && post.matchState !== 'pending';
    if (canPublish && (post.status === 'draft' || post.status === 'scheduled')) {
      actions.push({ key: 'now', label: 'Publish now', icon: 'send-outline', run: () => confirmPublishNow(post.id, publishNow) });
    }
    if (canPublish && post.status === 'failed') {
      actions.push({ key: 'retry', label: 'Retry publishing', icon: 'refresh', run: () => retryPublish(post.id).catch(failed) });
    }
    if (post.status === 'scheduled' || post.status === 'failed') {
      actions.push({
        key: 'cancel',
        label: 'Cancel schedule',
        icon: 'calendar-remove-outline',
        run: () =>
          confirmAction(
            'Cancel schedule?',
            'The post will not be published. It keeps its content and moves to the top of the plan without a date.',
            'Cancel schedule',
            () => cancelSchedule(post.id).catch(failed),
          ),
      });
    }
    actions.push(
      {
        key: 'published',
        label: 'Mark as published',
        icon: 'check-circle-outline',
        run: () =>
          confirmAction(
            'Mark as published?',
            'Use this if you published the post yourself. Its schedule is cancelled and it leaves the plan.',
            'Mark as published',
            () => markPublished(post.id).catch(failed),
            { destructive: false },
          ),
      },
      {
        key: 'remove',
        label: 'Remove from plan',
        icon: 'trash-can-outline',
        destructive: true,
        run: () =>
          confirmAction('Remove from plan?', 'The post is hidden from the grid. Its media is kept.', 'Remove', () =>
            removeFromPlan(post.id).catch(failed),
          ),
      },
    );
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlayScrim }]} onPress={onClose} accessibilityLabel="Close menu">
        <Pressable style={[styles.sheet, { backgroundColor: colors.background }]} accessibilityRole="menu">
          {locked ? (
            <AppText variant="footnote" color="textSubtle" style={styles.note}>
              This post is being published and cannot be changed.
            </AppText>
          ) : null}
          {actions.map((a) => (
            <Pressable
              key={a.key}
              accessibilityRole="menuitem"
              onPress={() => {
                onClose();
                void a.run();
              }}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.backgroundSubtler }]}
            >
              <MaterialCommunityIcons name={a.icon} size={22} color={a.destructive ? colors.notification : colors.icon} />
              <AppText variant="body" style={a.destructive ? { color: colors.notification } : undefined}>
                {a.label}
              </AppText>
            </Pressable>
          ))}
          <View style={styles.spacer} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 430,
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
    paddingTop: spacing.sm,
  },
  note: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  spacer: { height: spacing.lg },
});
