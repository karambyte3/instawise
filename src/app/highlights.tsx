import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { confirmAction, notify } from '@/components/common/dialogs';
import { imageSource, stillSource } from '@/media/resolveSource';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

const MAX_WIDTH = 430;
const MAX_TITLE = 30;

interface Item {
  key: string;
  id?: string;
  title: string;
  coverAssetId: string | null;
}

/**
 * Highlights editor (SPECS §6): entered by hand, because Instagram's API does not expose them.
 * Create, rename, change cover, reorder and remove. Nothing is written to Instagram.
 */
export default function HighlightsScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const highlights = usePlannerStore((s) => s.highlights);
  const assets = usePlannerStore((s) => s.assets);
  const posts = usePlannerStore((s) => s.posts);
  const replaceHighlights = usePlannerStore((s) => s.replaceHighlights);

  const [items, setItems] = useState<Item[]>(() =>
    [...highlights]
      .sort((a, b) => a.order - b.order)
      .map((h) => ({ key: h.id, id: h.id, title: h.title, coverAssetId: h.coverAssetId })),
  );
  const [coverFor, setCoverFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Covers come from photos already in the plan or imported from Instagram.
  const coverChoices = [...new Set(posts.filter((p) => p.status !== 'removed').flatMap((p) => p.mediaIds))]
    .map((id) => assets[id])
    .filter((a) => a && a.kind === 'image');

  const update = (key: string, change: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)));
  const shift = (index: number, delta: number) =>
    setItems((list) => {
      const to = index + delta;
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(to, 0, item!);
      return next;
    });
  const add = () =>
    setItems((list) => [...list, { key: `new-${Date.now()}`, title: 'New', coverAssetId: null }]);

  const invalid = items.some((i) => !i.title.trim());
  const changed =
    JSON.stringify(items.map(({ id, title, coverAssetId }) => ({ id, title, coverAssetId }))) !==
    JSON.stringify(
      [...highlights].sort((a, b) => a.order - b.order).map(({ id, title, coverAssetId }) => ({ id, title, coverAssetId })),
    );

  const save = async () => {
    if (invalid) return notify('Add a title', 'Every highlight needs a title.');
    setSaving(true);
    try {
      await replaceHighlights(items.map((i) => ({ id: i.id, title: i.title.trim(), coverAssetId: i.coverAssetId })));
      router.back();
    } catch (e) {
      notify('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };
  const cancel = () =>
    changed ? confirmAction('Discard changes?', 'Your changes to highlights will be lost.', 'Discard', () => router.back()) : router.back();

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" onPress={cancel} hitSlop={8} disabled={saving}>
            <AppText variant="bodyStrong">Cancel</AppText>
          </Pressable>
          <AppText variant="title3" accessibilityRole="header">
            Highlights
          </AppText>
          <Pressable accessibilityRole="button" onPress={save} hitSlop={8} disabled={saving || !changed}>
            <AppText variant="bodyStrong" color={changed ? 'textTag' : 'textSubtle'}>
              {saving ? 'Saving…' : 'Save'}
            </AppText>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <AppText variant="footnote" color="textSubtle">
            Instagram does not share highlights with apps, so they are set here by hand. They only change this preview.
          </AppText>
          {items.map((item, index) => (
            <View key={item.key} style={[styles.card, { borderColor: colors.borderSubtler }]}>
              <View style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Change cover of ${item.title}`}
                  onPress={() => setCoverFor(coverFor === item.key ? null : item.key)}
                  style={[styles.cover, { backgroundColor: colors.backgroundSubtler }]}
                >
                  {item.coverAssetId && assets[item.coverAssetId] ? (
                    <Image source={imageSource(stillSource(assets[item.coverAssetId]))} style={styles.coverImage} contentFit="cover" />
                  ) : (
                    <MaterialCommunityIcons name="image-plus" size={22} color={colors.iconSubtle} />
                  )}
                </Pressable>
                <TextInput
                  value={item.title}
                  onChangeText={(title) => update(item.key, { title: title.slice(0, MAX_TITLE) })}
                  accessibilityLabel="Highlight title"
                  placeholder="Title"
                  placeholderTextColor={colors.textSubtle}
                  style={[styles.input, { color: colors.text, borderColor: colors.borderSubtler }]}
                />
                <IconButton icon="arrow-up" label="Move earlier" disabled={index === 0} onPress={() => shift(index, -1)} />
                <IconButton icon="arrow-down" label="Move later" disabled={index === items.length - 1} onPress={() => shift(index, 1)} />
                <IconButton
                  icon="trash-can-outline"
                  label={`Remove ${item.title}`}
                  onPress={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                />
              </View>
              {coverFor === item.key ? (
                coverChoices.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
                    {coverChoices.map((a) => (
                      <Pressable
                        key={a!.id}
                        accessibilityRole="button"
                        accessibilityLabel="Use as cover"
                        onPress={() => {
                          update(item.key, { coverAssetId: a!.id });
                          setCoverFor(null);
                        }}
                        style={[
                          styles.choice,
                          { borderColor: item.coverAssetId === a!.id ? colors.textTag : 'transparent' },
                        ]}
                      >
                        <Image source={imageSource(stillSource(a))} style={styles.coverImage} contentFit="cover" />
                      </Pressable>
                    ))}
                  </ScrollView>
                ) : (
                  <AppText variant="footnote" color="textSubtle">
                    Add a photo to your plan first to use it as a cover.
                  </AppText>
                )
              ) : null}
            </View>
          ))}
          <Pressable accessibilityRole="button" onPress={add} style={[styles.add, { backgroundColor: colors.backgroundSubtler }]}>
            <Ionicons name="add" size={20} color={colors.icon} />
            <AppText variant="bodyStrong">New highlight</AppText>
          </Pressable>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function IconButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={{ opacity: disabled ? 0.3 : 1 }}
    >
      <MaterialCommunityIcons name={icon} size={22} color={colors.icon} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg },
  body: { padding: spacing.lg, gap: spacing.md },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, padding: spacing.sm, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cover: { width: 48, height: 48, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  coverImage: { width: '100%', height: '100%' },
  input: { flex: 1, borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, fontSize: 14 },
  strip: { gap: spacing.sm },
  choice: { width: 56, height: 56, borderRadius: 28, overflow: 'hidden', borderWidth: 2 },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, padding: spacing.md, borderRadius: radius.sm },
});
