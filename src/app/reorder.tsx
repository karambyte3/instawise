import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { confirmAction, notify } from '@/components/common/dialogs';
import { ReorderGrid } from '@/components/profile/ReorderGrid';
import { correctImportedOrder, importedGridOrder, orderProfileGrid, planReorder, type ReorderPlan } from '@/domain/grid';
import type { Post } from '@/domain/types';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

const MAX_WIDTH = 430;

function formatSlot(at: string, timeZone: string) {
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone }).format(
      new Date(at),
    );
  } catch {
    return at.slice(0, 16).replace('T', ' ');
  }
}

/**
 * Reorder grid mode (SPECS §4). Nothing is saved until Done; Cancel discards everything.
 * Moving scheduled posts swaps their dates, which is confirmed before saving.
 *
 * `?mode=instagram` is the one-time correction of the imported order (SPECS §4 fallback): only
 * imported posts are shown, and Done saves their order as the real Instagram order.
 */
export default function ReorderScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return mode === 'instagram' ? <InstagramOrderScreen /> : <PlanReorderScreen />;
}

function InstagramOrderScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const posts = usePlannerStore((s) => s.posts);
  const assets = usePlannerStore((s) => s.assets);
  const variant = usePlannerStore((s) => s.gridVariant);
  const updateGrid = usePlannerStore((s) => s.updateGrid);

  const initial = useMemo(() => importedGridOrder(posts, variant).map((p) => p.id), [posts, variant]);
  const [order, setOrder] = useState<string[]>(initial);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const byId = new Map(posts.map((p) => [p.id, p]));
  const items = order.map((id) => byId.get(id)).filter((p): p is Post => !!p);

  const onMove = (from: number, to: number) => {
    setOrder((current) => {
      const next = [...current];
      const [id] = next.splice(from, 1);
      next.splice(to, 0, id!);
      return next;
    });
  };

  const done = async () => {
    if (order.join() === initial.join() && variant.originalImportedOrder) return router.back();
    setSaving(true);
    try {
      await updateGrid(correctImportedOrder(posts, variant, order));
      router.back();
    } catch (e) {
      notify('Could not save the order', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} disabled={saving}>
            <AppText variant="bodyStrong">Cancel</AppText>
          </Pressable>
          <AppText variant="title3" accessibilityRole="header">
            Match Instagram order
          </AppText>
          <Pressable accessibilityRole="button" onPress={() => void done()} hitSlop={8} disabled={saving}>
            <AppText variant="bodyStrong" color="textTag">
              {saving ? 'Saving…' : 'Done'}
            </AppText>
          </Pressable>
        </View>
        <AppText variant="footnote" color="textSubtle" style={styles.hint}>
          Instagram does not share how you rearranged your profile, so posts are shown by date. Drag your published posts
          into the same order as on your Instagram profile (on a touch screen, press and hold a post first). Leave pinned posts out: pin them from the grid instead. New
          posts will appear on top. This never changes Instagram.
        </AppText>
        <ScrollView scrollEnabled={Platform.OS !== 'web' ? !dragging : true}>
          <ReorderGrid
            pinned={[]}
            items={items}
            assets={assets}
            width={width}
            lockedIds={new Set()}
            onMove={onMove}
            onDragActive={setDragging}
          />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function PlanReorderScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const posts = usePlannerStore((s) => s.posts);
  const assets = usePlannerStore((s) => s.assets);
  const variant = usePlannerStore((s) => s.gridVariant);
  const commitReorder = usePlannerStore((s) => s.commitReorder);

  const initial = useMemo(() => orderProfileGrid(posts, variant), [posts, variant]);
  const pinnedIds = new Set(variant.pinnedPostIds);
  const pinned = initial.filter((p) => pinnedIds.has(p.id));
  const [order, setOrder] = useState<string[]>(() => initial.filter((p) => !pinnedIds.has(p.id)).map((p) => p.id));
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);

  const byId = new Map(posts.map((p) => [p.id, p]));
  const items = order.map((id) => byId.get(id)).filter((p): p is Post => !!p);
  const lockedIds = new Set(posts.filter((p) => p.status === 'publishing').map((p) => p.id));
  const changed = order.join() !== initial.filter((p) => !pinnedIds.has(p.id)).map((p) => p.id).join();

  const onMove = (from: number, to: number) => {
    setOrder((current) => {
      const next = [...current];
      const [id] = next.splice(from, 1);
      next.splice(to, 0, id!);
      return next;
    });
  };

  const save = async (plan: ReorderPlan) => {
    setSaving(true);
    try {
      await commitReorder(plan);
      if (plan.keptDateGroups) {
        notify(
          'Posts without a date stay on top',
          'Posts without a date are always shown above scheduled posts. Give a post a date to move it lower.',
        );
      }
      router.back();
    } catch (e) {
      notify('Could not save the new order', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const done = () => {
    if (!changed) return router.back();
    const plan = planReorder(posts, variant, order);
    const blocked = plan.scheduleChanges.filter((c) => lockedIds.has(c.postId));
    if (blocked.length > 0) {
      notify('A post is being published', 'Its date can no longer change. Move the other posts around it instead.');
      return;
    }
    if (plan.scheduleChanges.length === 0) return void save(plan);
    const lines = plan.scheduleChanges.map(
      (c, i) => `Post ${i + 1}: ${formatSlot(c.from.at, c.from.timezone)} → ${formatSlot(c.to.at, c.to.timezone)}`,
    );
    confirmAction(
      'Change publishing dates?',
      `The grid order follows the dates, so these scheduled posts swap dates:\n${lines.join('\n')}`,
      'Change dates',
      () => void save(plan),
      { destructive: false },
    );
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8} disabled={saving}>
            <AppText variant="bodyStrong">Cancel</AppText>
          </Pressable>
          <AppText variant="title3" accessibilityRole="header">
            Reorder grid
          </AppText>
          <Pressable accessibilityRole="button" onPress={done} hitSlop={8} disabled={saving}>
            <AppText variant="bodyStrong" color="textTag">
              {saving ? 'Saving…' : 'Done'}
            </AppText>
          </Pressable>
        </View>
        <AppText variant="footnote" color="textSubtle" style={styles.hint}>
          Drag a post to a new place (on a touch screen, press and hold it first). Or select a post and use Move
          earlier / Move later. Changes are only a preview of your plan and never change Instagram.
        </AppText>
        <ScrollView scrollEnabled={Platform.OS !== 'web' ? !dragging : true}>
          <ReorderGrid
            pinned={pinned}
            items={items}
            assets={assets}
            width={width}
            lockedIds={lockedIds}
            onMove={onMove}
            onDragActive={setDragging}
          />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg },
  hint: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
});
