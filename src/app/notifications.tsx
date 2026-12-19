import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { plannerApi, type AppNotification } from '@/api/planner';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

const MAX_WIDTH = 430;

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  'publish.succeeded': 'checkmark-circle-outline',
  'publish.failed': 'alert-circle-outline',
  'publish.needs_attention': 'help-circle-outline',
  'publish.delayed': 'time-outline',
  'connection.needs_reconnect': 'link-outline',
  'match.needs_confirmation': 'git-compare-outline',
};

/**
 * Notification history (SPECS §7): real publishing outcomes with links to the post. Always
 * available, whether or not Web Push is on.
 */
export default function NotificationsScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const posts = usePlannerStore((s) => s.posts);
  const refreshStore = usePlannerStore((s) => s.refresh);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await plannerApi.notifications();
      setItems(r.items);
      setError(null);
      if (r.unread > 0) {
        await plannerApi.markNotificationsRead();
        usePlannerStore.setState({ unreadNotifications: 0 });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void refreshStore();
  }, [load, refreshStore]);

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={colors.icon} />
          </Pressable>
          <AppText variant="title3" accessibilityRole="header">
            Notifications
          </AppText>
          <View style={styles.side} />
        </View>
        {error ? (
          <AppText color="notification" style={styles.pad}>
            {error}
          </AppText>
        ) : null}
        <FlatList
          data={items}
          keyExtractor={(n) => n.id}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
          ListEmptyComponent={
            loading ? undefined : (
              <AppText color="textSubtle" style={styles.pad}>
                Publishing results will appear here.
              </AppText>
            )
          }
          renderItem={({ item }) => {
            const exists = item.postId ? posts.some((p) => p.id === item.postId) : false;
            return (
              <Pressable
                accessibilityRole={exists ? 'link' : 'text'}
                disabled={!exists}
                onPress={() => exists && router.push({ pathname: '/post/[id]', params: { id: item.postId! } })}
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.backgroundSubtler }]}
              >
                <Ionicons
                  name={ICONS[item.event] ?? 'notifications-outline'}
                  size={24}
                  color={item.event === 'publish.succeeded' ? colors.icon : colors.notification}
                />
                <View style={styles.text}>
                  <AppText variant={item.readAt ? 'body' : 'bodyStrong'}>{item.title}</AppText>
                  {item.message ? <AppText color="textSubtle">{item.message}</AppText> : null}
                  <AppText variant="footnote" color="textSubtle">
                    {new Date(item.createdAt).toLocaleString()}
                  </AppText>
                </View>
              </Pressable>
            );
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  side: { width: 28 },
  pad: { padding: spacing.lg },
  row: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, alignItems: 'flex-start' },
  text: { flex: 1, gap: 2 },
});
