import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CroppedImage } from '@/components/media/CroppedImage';
import { gridThumbnailRect } from '@/domain/crop';
import { thumbnailAssetId } from '@/domain/grid';
import { deviceTimeZone, utcToWallTime } from '@/domain/time';
import type { MediaAsset, Post } from '@/domain/types';
import { stillSource } from '@/media/resolveSource';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

const MAX_WIDTH = 430;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Day and time of a post in its own timezone (SPECS §7: 19:00 Sofia stays 19:00 Sofia). */
function wallOf(post: Post) {
  return utcToWallTime(post.scheduledAt!, post.timezone ?? deviceTimeZone());
}

const STATUS_LABEL: Partial<Record<Post['status'], string>> = {
  publishing: 'Publishing',
  failed: 'Failed',
  published: 'Published',
};

/**
 * Calendar (SPECS §7): the same schedule as the grid. Changing a date in the editor moves the
 * post in the grid, and reordering the grid swaps dates, so the two never disagree.
 */
export default function CalendarScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const posts = usePlannerStore((s) => s.posts);
  const assets = usePlannerStore((s) => s.assets);
  const today = utcToWallTime(Date.now(), deviceTimeZone());
  const [month, setMonth] = useState({ year: today.year, month: today.month });
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const planned = posts.filter((p) => p.origin === 'planned' && p.status !== 'removed');
  const byDay = useMemo(() => {
    const map = new Map<string, Post[]>();
    for (const p of planned) {
      if (!p.scheduledAt) continue;
      const w = wallOf(p);
      const key = dayKey(w.year, w.month, w.day);
      map.set(key, [...(map.get(key) ?? []), p]);
    }
    for (const list of map.values()) list.sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!));
    return map;
  }, [planned]);
  const undated = planned.filter((p) => !p.scheduledAt);

  const first = new Date(Date.UTC(month.year, month.month - 1, 1));
  const daysInMonth = new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const cellWidth = (width - spacing.lg * 2) / 7;
  const monthLabel = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const shift = (delta: number) => {
    const m = month.month - 1 + delta;
    setMonth({ year: month.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 + 1 });
    setSelectedDay(null);
  };

  const monthPrefix = `${month.year}-${pad(month.month)}`;
  const listDays = [...byDay.keys()].filter((k) => (selectedDay ? k === selectedDay : k.startsWith(monthPrefix))).sort();
  const openPost = (p: Post) =>
    p.status === 'draft' || p.status === 'scheduled' || p.status === 'failed'
      ? router.push({ pathname: '/post/edit', params: { id: p.id } })
      : router.push({ pathname: '/post/[id]', params: { id: p.id } });

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={colors.icon} />
          </Pressable>
          <AppText variant="title3" accessibilityRole="header">
            Calendar
          </AppText>
          <View style={styles.side} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.monthRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => shift(-1)} hitSlop={8}>
              <Ionicons name="chevron-back" size={22} color={colors.icon} />
            </Pressable>
            <AppText variant="headline">{monthLabel}</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => shift(1)} hitSlop={8}>
              <Ionicons name="chevron-forward" size={22} color={colors.icon} />
            </Pressable>
          </View>
          <View style={styles.weekRow}>
            {WEEKDAYS.map((d) => (
              <AppText key={d} variant="caption1" color="textSubtle" style={[styles.weekday, { width: cellWidth }]}>
                {d}
              </AppText>
            ))}
          </View>
          <View style={styles.monthGrid}>
            {cells.map((day, i) => {
              if (day === null) return <View key={`e${i}`} style={{ width: cellWidth, height: cellWidth }} />;
              const key = dayKey(month.year, month.month, day);
              const count = byDay.get(key)?.length ?? 0;
              const isToday = key === dayKey(today.year, today.month, today.day);
              const isSelected = key === selectedDay;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={`${day} ${monthLabel}${count ? `, ${count} post${count > 1 ? 's' : ''}` : ''}`}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setSelectedDay(isSelected ? null : key)}
                  style={[
                    styles.day,
                    { width: cellWidth, height: cellWidth },
                    isSelected && { backgroundColor: colors.backgroundSubtler },
                  ]}
                >
                  <AppText variant={isToday ? 'bodyStrong' : 'body'} color={isToday ? 'textTag' : 'text'}>
                    {day}
                  </AppText>
                  {count > 0 ? <View style={[styles.dot, { backgroundColor: colors.textTag }]} /> : null}
                </Pressable>
              );
            })}
          </View>

          {listDays.length === 0 ? (
            <AppText color="textSubtle">No posts scheduled {selectedDay ? 'on this day' : 'this month'}.</AppText>
          ) : (
            listDays.map((key) => (
              <View key={key} style={styles.section}>
                <AppText variant="footnote" color="textSubtle">
                  {key}
                </AppText>
                {byDay.get(key)!.map((p) => (
                  <PostRow key={p.id} post={p} assets={assets} onPress={() => openPost(p)} />
                ))}
              </View>
            ))
          )}

          {undated.length > 0 ? (
            <View style={styles.section}>
              <AppText variant="footnote" color="textSubtle">
                NO DATE
              </AppText>
              {undated.map((p) => (
                <PostRow key={p.id} post={p} assets={assets} onPress={() => openPost(p)} />
              ))}
            </View>
          ) : null}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function PostRow({ post, assets, onPress }: { post: Post; assets: Record<string, MediaAsset>; onPress: () => void }) {
  const { colors } = useTheme();
  const asset = assets[thumbnailAssetId(post) ?? ''];
  const w = post.scheduledAt ? wallOf(post) : null;
  const device = deviceTimeZone();
  const status = STATUS_LABEL[post.status];
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.row}>
      <View style={[styles.thumb, { backgroundColor: colors.gridPlaceholder }]}>
        {asset ? <CroppedImage source={stillSource(asset)} rect={gridThumbnailRect(post, asset)} width={45} height={60} /> : null}
      </View>
      <View style={styles.rowText}>
        <AppText variant="bodyStrong">
          {w ? `${pad(w.hour)}:${pad(w.minute)}` : 'No date'}
          {post.timezone && post.timezone !== device ? ` (${post.timezone})` : ''}
          {status ? ` · ${status}` : ''}
        </AppText>
        <AppText numberOfLines={1} color="textSubtle">
          {post.caption || `${post.kind === 'reel' ? 'Reel' : post.kind === 'carousel' ? 'Carousel' : 'Photo'} without caption`}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  side: { width: 28 },
  body: { padding: spacing.lg, gap: spacing.md },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  weekRow: { flexDirection: 'row' },
  weekday: { textAlign: 'center' },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  day: { alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, gap: 2 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  section: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  thumb: { width: 45, height: 60, overflow: 'hidden', borderRadius: 2 },
  rowText: { flex: 1, gap: 2 },
});
