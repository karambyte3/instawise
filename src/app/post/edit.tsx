import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CropEditor } from '@/components/media/CropEditor';
import { PostView } from '@/components/post/PostView';
import { ScheduleField } from '@/components/post/ScheduleField';
import { PostGrid } from '@/components/profile/PostGrid';
import limitsJson from '@/config/instagramLimits.json';
import {
  closestFeedAspect,
  ensureCrop,
  FEED_ASPECT_RATIOS,
  FULL_RECT,
  GRID_ASPECT,
  regionSize,
} from '@/domain/crop';
import {
  buildPost,
  deriveKind,
  draftFromPost,
  publishIssues,
  validateDraft,
  type InstagramLimits,
  type PostDraft,
} from '@/domain/draft';
import { orderProfileGrid, variantAfterSave } from '@/domain/grid';
import type { CropRect, FeedAspect, MediaAsset, Post } from '@/domain/types';
import { newId } from '@/lib/id';
import {
  formatBytes,
  frameAsCover,
  importPickedAsset,
  pickFromDevice,
  previewFrames,
  storageWarning,
} from '@/media/mediaLibrary';
import { imageSource, stillSource } from '@/media/resolveSource';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

const limits = limitsJson as InstagramLimits & { photoGridCropAdjustable: boolean };
const MAX_WIDTH = 430;
const KIND_LABEL = { photo: 'Photo', carousel: 'Carousel', reel: 'Reel' } as const;

function emptyDraft(): PostDraft {
  return {
    id: newId('p'),
    mediaIds: [],
    feedAspect: '4:5',
    feedRects: {},
    caption: '',
    hashtagsText: '',
    location: '',
    schedule: null,
  };
}

function confirm(title: string, message: string, action: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    // Alert has no buttons on web; the web build is only a preview.
    if (globalThis.confirm?.(`${title}\n\n${message}`) ?? true) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);
}

/** Create / edit a planned post (SPECS §5). Nothing is written until Save. */
export default function EditPostScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const contentWidth = width - spacing.lg * 2;

  const profile = usePlannerStore((s) => s.profile);
  const posts = usePlannerStore((s) => s.posts);
  const storeAssets = usePlannerStore((s) => s.assets);
  const variant = usePlannerStore((s) => s.gridVariant);
  const savePost = usePlannerStore((s) => s.savePost);
  const removeFromPlan = usePlannerStore((s) => s.removeFromPlan);
  const discardUnsavedAssets = usePlannerStore((s) => s.discardUnsavedAssets);

  const existing = useMemo(() => posts.find((p) => p.id === id && p.origin === 'planned'), [posts, id]);
  const [initial] = useState<PostDraft>(() => (existing ? draftFromPost(existing, '4:5') : emptyDraft()));
  const [draft, setDraft] = useState<PostDraft>(initial);
  /** Media imported in this session; deleted again if the post is not saved. */
  const [sessionAssets, setSessionAssets] = useState<MediaAsset[]>([]);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [frames, setFrames] = useState<{ timeMs: number; uri: string }[]>([]);
  const [attemptedSave, setAttemptedSave] = useState(false);

  const assets = useMemo(
    () => ({ ...storeAssets, ...Object.fromEntries(sessionAssets.map((a) => [a.id, a])) }),
    [storeAssets, sessionAssets],
  );
  const kind = deriveKind(draft.mediaIds, assets);
  const errors = validateDraft(draft, assets, limits, Date.now());
  const issues = publishIssues(draft, assets, limits);
  // Errors already list blocking issues for dated posts; undated posts show them as notes.
  const previewNotes = [...(draft.schedule ? [] : issues.blocking), ...issues.previewOnly];
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const selectedId = draft.mediaIds[Math.min(selected, draft.mediaIds.length - 1)];
  const selectedAsset = selectedId ? assets[selectedId] : undefined;
  const firstAsset = draft.mediaIds[0] ? assets[draft.mediaIds[0]] : undefined;
  const reelVideo = kind === 'reel' ? firstAsset : undefined;
  const aspect = FEED_ASPECT_RATIOS[draft.feedAspect];

  // Reel cover frames (temporary previews, not stored).
  useEffect(() => {
    let cancelled = false;
    setFrames([]);
    if (reelVideo) {
      previewFrames(reelVideo, 8)
        .then((f) => !cancelled && setFrames(f))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [reelVideo]);

  const update = (patch: Partial<PostDraft>) => setDraft((d) => ({ ...d, ...patch }));

  /** The grid crop is relative to the first slide's feed crop, so it resets when that changes. */
  const setMedia = (mediaIds: string[]) =>
    setDraft((d) => ({
      ...d,
      mediaIds,
      gridCrop: mediaIds[0] === d.mediaIds[0] ? d.gridCrop : undefined,
    }));

  const addMedia = async () => {
    const remaining = limits.carouselMaxItems - draft.mediaIds.length;
    if (remaining <= 0) {
      setNotices([`A carousel can have at most ${limits.carouselMaxItems} items.`]);
      return;
    }
    const picked = await pickFromDevice({ multiple: true, selectionLimit: remaining });
    if (picked.length === 0) return;
    const newNotices: string[] = [];
    const imported: MediaAsset[] = [];
    try {
      for (const [i, p] of picked.entries()) {
        const label = picked.length > 1 ? `Uploading ${i + 1} of ${picked.length}` : 'Uploading';
        setBusy(`${label}…`);
        const warning = p.type === 'video' ? storageWarning(p.fileSize) : null;
        if (warning) newNotices.push(warning);
        const asset = await importPickedAsset(p, (f) => setBusy(`${label}… ${Math.round(f * 100)}%`));
        if (asset.kind === 'video' && asset.fileSizeBytes) {
          newNotices.push(`Video ${draft.mediaIds.length + imported.length + 1}: ${formatBytes(asset.fileSizeBytes)}`);
        }
        imported.push(asset);
      }
    } catch (e) {
      newNotices.push(`Upload failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
    if (imported.length === 0) {
      setNotices(newNotices);
      return;
    }
    setSessionAssets((s) => [...s, ...imported]);
    setDraft((d) => {
      const mediaIds = [...d.mediaIds, ...imported.map((a) => a.id)];
      const first = d.mediaIds.length === 0 ? imported[0] : undefined;
      return {
        ...d,
        mediaIds,
        // New post: start with the aspect closest to the first photo.
        feedAspect: first ? closestFeedAspect(first, limits.feedAspects) : d.feedAspect,
        gridCrop: first ? undefined : d.gridCrop,
      };
    });
    setNotices(newNotices);
  };

  const moveSelected = (delta: number) => {
    const from = Math.min(selected, draft.mediaIds.length - 1);
    const to = from + delta;
    if (to < 0 || to >= draft.mediaIds.length) return;
    const ids = [...draft.mediaIds];
    [ids[from], ids[to]] = [ids[to]!, ids[from]!];
    setMedia(ids);
    setSelected(to);
  };

  const removeSelected = () => {
    if (!selectedId) return;
    setMedia(draft.mediaIds.filter((m) => m !== selectedId));
    setSelected((s) => Math.max(0, s - 1));
  };

  const setAspect = (a: FeedAspect) => update({ feedAspect: a, gridCrop: undefined });

  const setFeedRect = (assetId: string, rect: CropRect) =>
    setDraft((d) => ({ ...d, feedRects: { ...d.feedRects, [assetId]: rect } }));

  const chooseFrame = async (timeMs: number) => {
    if (!reelVideo) return;
    setBusy('Creating cover…');
    try {
      const cover = await frameAsCover(reelVideo, timeMs);
      setSessionAssets((s) => [...s, cover]);
      update({ coverAssetId: cover.id, coverFrameMs: timeMs, gridCrop: undefined });
    } catch (e) {
      setNotices([`Could not use this frame: ${e instanceof Error ? e.message : String(e)}`]);
    } finally {
      setBusy(null);
    }
  };

  const coverFromDevice = async () => {
    const [picked] = await pickFromDevice({ multiple: false, mediaTypes: ['images'] });
    if (!picked) return;
    setBusy('Uploading cover…');
    try {
      const cover = await importPickedAsset(picked);
      setSessionAssets((s) => [...s, cover]);
      update({ coverAssetId: cover.id, coverFrameMs: undefined, gridCrop: undefined });
    } catch (e) {
      setNotices([`Import failed: ${e instanceof Error ? e.message : String(e)}`]);
    } finally {
      setBusy(null);
    }
  };

  const builtPost = (): Post | null =>
    draft.mediaIds.length === 0
      ? null
      : buildPost(draft, assets, { profileId: profile.id, existing, now: new Date().toISOString() });

  const save = async () => {
    setAttemptedSave(true);
    const post = builtPost();
    if (!post || errors.length > 0) return;
    const used = new Set([...post.mediaIds, ...(post.coverAssetId ? [post.coverAssetId] : [])]);
    const keep = sessionAssets.filter((a) => used.has(a.id));
    const drop = sessionAssets.filter((a) => !used.has(a.id));
    const replaced = existing
      ? [...existing.mediaIds, ...(existing.coverAssetId ? [existing.coverAssetId] : [])].filter((m) => !used.has(m))
      : [];
    setBusy('Saving…');
    try {
      await savePost(post, keep, replaced);
      discardUnsavedAssets(drop);
      router.back();
    } catch (e) {
      setNotices([`Could not save: ${e instanceof Error ? e.message : String(e)}`]);
    } finally {
      setBusy(null);
    }
  };

  const cancel = () => {
    const leave = () => {
      discardUnsavedAssets(sessionAssets);
      router.back();
    };
    if (dirty) confirm('Discard changes?', 'Your changes to this post will be lost.', 'Discard', leave);
    else leave();
  };

  const remove = () =>
    confirm('Remove from plan?', 'The post is hidden from the grid. Its media is kept.', 'Remove', async () => {
      if (!existing) return;
      await removeFromPlan(existing.id);
      discardUnsavedAssets(sessionAssets);
      router.dismissAll();
    });

  // Grid crop editor input: first slide inside its feed crop, or the full Reel cover.
  const gridSourceAsset = kind === 'reel' ? (draft.coverAssetId ? assets[draft.coverAssetId] : firstAsset) : firstAsset;
  const gridBase: CropRect =
    kind === 'reel' || !gridSourceAsset ? FULL_RECT : ensureCrop(draft.feedRects[gridSourceAsset.id], gridSourceAsset, aspect);
  const gridValue = gridSourceAsset
    ? ensureCrop(draft.gridCrop, regionSize(gridSourceAsset, gridBase), GRID_ASPECT)
    : undefined;
  const gridAdjustable = kind === 'reel' || limits.photoGridCropAdjustable;

  // Grid preview: the first rows of the profile with this post in place.
  const previewPost = builtPost();
  const previewGrid = previewPost
    ? orderProfileGrid(
        [previewPost, ...posts.filter((p) => p.id !== previewPost.id)],
        variantAfterSave(variant, previewPost),
      ).slice(0, 6)
    : [];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={[styles.header, { borderBottomColor: colors.borderSubtler }]}>
          <Pressable accessibilityRole="button" onPress={cancel} hitSlop={8}>
            <AppText variant="body">Cancel</AppText>
          </Pressable>
          <AppText variant="title3">{existing ? 'Edit post' : 'New post'}</AppText>
          <Pressable accessibilityRole="button" onPress={save} hitSlop={8} disabled={busy !== null}>
            <AppText variant="bodyStrong" color="textTag">
              Save
            </AppText>
          </Pressable>
        </View>

        <ScrollView
          scrollEnabled={scrollEnabled}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* Media */}
          <Section title={kind ? `${KIND_LABEL[kind]} · ${draft.mediaIds.length} item${draft.mediaIds.length === 1 ? '' : 's'}` : 'Media'}>
            {draft.mediaIds.length === 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={addMedia}
                style={[styles.emptyMedia, { borderColor: colors.borderSubtler, height: contentWidth * 0.75 }]}
              >
                <MaterialCommunityIcons name="image-multiple-outline" size={40} color={colors.iconSubtle} />
                <AppText variant="bodyStrong">Select photos or a video</AppText>
                <AppText variant="footnote" color="textSubtle">
                  One photo, a carousel of up to {limits.carouselMaxItems} items, or one video for a Reel
                </AppText>
              </Pressable>
            ) : (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
                  {draft.mediaIds.map((mid, i) => {
                    const a = assets[mid];
                    const active = mid === selectedId;
                    return (
                      <Pressable
                        key={`${mid}-${i}`}
                        onPress={() => setSelected(i)}
                        accessibilityLabel={`Item ${i + 1}`}
                        style={[styles.thumb, { borderColor: active ? colors.textTag : 'transparent' }]}
                      >
                        <Image source={imageSource(stillSource(a))} style={styles.thumbImage} contentFit="cover" />
                        {a?.kind === 'video' ? (
                          <MaterialCommunityIcons name="play" size={16} color={colors.onMedia} style={styles.thumbBadge} />
                        ) : null}
                      </Pressable>
                    );
                  })}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Add media"
                    onPress={addMedia}
                    style={[styles.thumb, styles.addThumb, { backgroundColor: colors.backgroundSubtler }]}
                  >
                    <MaterialCommunityIcons name="plus" size={24} color={colors.icon} />
                  </Pressable>
                </ScrollView>
                {draft.mediaIds.length > 0 ? (
                  <View style={styles.itemTools}>
                    <SmallButton icon="chevron-left" label="Move left" onPress={() => moveSelected(-1)} />
                    <SmallButton icon="chevron-right" label="Move right" onPress={() => moveSelected(1)} />
                    <SmallButton icon="trash-can-outline" label="Remove item" onPress={removeSelected} />
                  </View>
                ) : null}
              </>
            )}
          </Section>

          {/* Feed crop (photos and carousels) */}
          {kind && kind !== 'reel' && selectedAsset ? (
            <Section title="Feed crop" hint={draft.mediaIds.length > 1 ? 'All slides use the first slide’s aspect ratio.' : undefined}>
              <View style={styles.chips}>
                {limits.feedAspects.map((a) => (
                  <Chip
                    key={a}
                    label={limits.publishableFeedAspects.includes(a) ? a : `${a} · preview`}
                    active={a === draft.feedAspect}
                    onPress={() => setAspect(a)}
                  />
                ))}
              </View>
              <CropEditor
                source={stillSource(selectedAsset)}
                image={selectedAsset}
                aspect={aspect}
                value={ensureCrop(draft.feedRects[selectedAsset.id], selectedAsset, aspect)}
                onChange={(r) => setFeedRect(selectedAsset.id, r)}
                onActiveChange={(a) => setScrollEnabled(!a)}
                width={contentWidth}
              />
            </Section>
          ) : null}

          {/* Reel cover */}
          {kind === 'reel' && reelVideo ? (
            <Section title="Cover" hint="Choose a frame from the video or a photo from your device.">
              {reelVideo.durationSec ? (
                <AppText variant="footnote" color="textSubtle">
                  {Math.round(reelVideo.durationSec)} s
                  {reelVideo.fileSizeBytes ? ` · ${formatBytes(reelVideo.fileSizeBytes)}` : ''}
                </AppText>
              ) : null}
              {frames.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
                  {frames.map((f) => (
                    <Pressable
                      key={f.timeMs}
                      onPress={() => chooseFrame(f.timeMs)}
                      accessibilityLabel={`Frame at ${Math.round(f.timeMs / 1000)} s`}
                      style={[
                        styles.frame,
                        { borderColor: draft.coverFrameMs === f.timeMs ? colors.textTag : 'transparent' },
                      ]}
                    >
                      <Image source={{ uri: f.uri }} style={styles.thumbImage} contentFit="cover" />
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              <SmallButton icon="image-outline" label="Cover from device" text="Cover from device" onPress={coverFromDevice} />
            </Section>
          ) : null}

          {/* Grid crop */}
          {gridSourceAsset && gridValue ? (
            <Section
              title="Grid thumbnail (3:4)"
              hint={
                gridAdjustable
                  ? kind === 'reel'
                    ? 'Position of the cover in the profile grid.'
                    : limits.photoGridCropPublishable
                      ? 'Position inside the feed crop. Default: centre.'
                      : 'Preview only: Instagram centres photo thumbnails when publishing. Default: centre.'
                  : 'Instagram centres photo thumbnails; position is locked.'
              }
            >
              <View style={styles.gridRow}>
                <CropEditor
                  source={stillSource(gridSourceAsset)}
                  image={gridSourceAsset}
                  baseRect={gridBase}
                  aspect={GRID_ASPECT}
                  value={gridValue}
                  onChange={(r) => update({ gridCrop: r })}
                  onActiveChange={(a) => setScrollEnabled(!a)}
                  width={contentWidth * 0.6}
                  disabled={!gridAdjustable}
                />
              </View>
            </Section>
          ) : null}

          {/* Grid preview */}
          {previewPost ? (
            <Section title="Preview in grid">
              <PostGrid posts={previewGrid} assets={assets} pinnedIds={variant.pinnedPostIds} width={contentWidth} />
              <SmallButton icon="eye-outline" label="Preview post" text="Preview post" onPress={() => setPreviewOpen(true)} />
            </Section>
          ) : null}

          {/* Details */}
          <Section title="Caption">
            <Field
              value={draft.caption}
              onChangeText={(caption) => update({ caption })}
              placeholder="Write a caption…"
              multiline
            />
            <AppText variant="footnote" color="textSubtle">
              {draft.caption.length} / {limits.captionMaxLength}
            </AppText>
          </Section>
          <Section title="Hashtags">
            <Field
              value={draft.hashtagsText}
              onChangeText={(hashtagsText) => update({ hashtagsText })}
              placeholder="#landscape #sofia"
              autoCapitalize="none"
            />
          </Section>
          <Section title="Location">
            <Field value={draft.location} onChangeText={(location) => update({ location })} placeholder="Add location" />
          </Section>
          <ScheduleField value={draft.schedule} onChange={(schedule) => update({ schedule })} />

          {previewNotes.map((n) => (
            <AppText key={n} variant="footnote" color="textSubtle">
              {n}
            </AppText>
          ))}
          {notices.map((n) => (
            <AppText key={n} variant="footnote" color="textSubtle">
              {n}
            </AppText>
          ))}
          {(attemptedSave || draft.mediaIds.length > 0) && errors.length > 0
            ? errors.map((e) => (
                <AppText key={e} variant="footnote" style={{ color: colors.notification }}>
                  {e}
                </AppText>
              ))
            : null}

          {existing ? (
            <Pressable accessibilityRole="button" onPress={remove} style={styles.removeButton}>
              <AppText variant="bodyStrong" style={{ color: colors.notification }}>
                Remove from plan
              </AppText>
            </Pressable>
          ) : null}
        </ScrollView>

        {busy ? (
          <View style={[StyleSheet.absoluteFill, styles.busy]}>
            <ActivityIndicator color="#fff" />
            <AppText variant="bodyStrong" style={{ color: '#fff' }}>
              {busy}
            </AppText>
          </View>
        ) : null}
      </View>

      <Modal visible={previewOpen && previewPost !== null} animationType="slide" onRequestClose={() => setPreviewOpen(false)}>
        <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
          <View style={[styles.column, { width }]}>
            <View style={[styles.header, { borderBottomColor: colors.borderSubtler }]}>
              <View style={styles.headerSide} />
              <AppText variant="title3">Preview</AppText>
              <Pressable accessibilityRole="button" onPress={() => setPreviewOpen(false)} hitSlop={8} style={styles.headerSide}>
                <AppText variant="bodyStrong" color="textTag">
                  Done
                </AppText>
              </Pressable>
            </View>
            <ScrollView>
              {previewPost ? <PostView post={previewPost} assets={assets} profile={profile} width={width} /> : null}
            </ScrollView>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="bodyStrong">{title}</AppText>
      {hint ? (
        <AppText variant="footnote" color="textSubtle">
          {hint}
        </AppText>
      ) : null}
      {children}
    </View>
  );
}

function Field(props: React.ComponentProps<typeof TextInput>) {
  const { colors } = useTheme();
  return (
    <TextInput
      placeholderTextColor={colors.textSubtle}
      {...props}
      style={[
        styles.input,
        props.multiline ? styles.multiline : null,
        { color: colors.text, borderColor: colors.borderSubtler },
      ]}
    />
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: active ? colors.text : colors.backgroundSubtler }]}
    >
      <AppText variant="bodyStrong" style={{ color: active ? colors.background : colors.text }}>
        {label}
      </AppText>
    </Pressable>
  );
}

function SmallButton({
  icon,
  label,
  text,
  onPress,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  label: string;
  text?: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.smallButton, { backgroundColor: colors.backgroundSubtler }]}
    >
      <MaterialCommunityIcons name={icon} size={20} color={colors.icon} />
      {text ? <AppText variant="bodyStrong">{text}</AppText> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  header: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerSide: { minWidth: 48, alignItems: 'flex-end' },
  content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xl * 2 },
  section: { gap: spacing.sm },
  emptyMedia: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
  },
  strip: { gap: spacing.sm },
  thumb: { width: 64, height: 64, borderRadius: radius.sm, borderWidth: 2, overflow: 'hidden' },
  thumbImage: { width: '100%', height: '100%' },
  thumbBadge: { position: 'absolute', right: 2, top: 2 },
  addThumb: { alignItems: 'center', justifyContent: 'center' },
  frame: { width: 54, height: 96, borderRadius: radius.sm, borderWidth: 2, overflow: 'hidden' },
  itemTools: { flexDirection: 'row', gap: spacing.sm },
  chips: { flexDirection: 'row', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.s6, borderRadius: radius.sm },
  gridRow: { alignItems: 'center' },
  input: { borderWidth: 1, borderRadius: radius.sm, padding: spacing.sm, fontSize: 14 },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  smallButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.s6,
    borderRadius: radius.sm,
  },
  removeButton: { alignItems: 'center', paddingVertical: spacing.md },
  busy: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
});
