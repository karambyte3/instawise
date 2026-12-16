import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRef } from 'react';
import { PanResponder, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { centeredCrop, composeRect, FULL_RECT, panCrop, regionSize, zoomCrop, type Size } from '@/domain/crop';
import type { AssetSource, CropRect } from '@/domain/types';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

import { CroppedImage } from './CroppedImage';

interface CropEditorProps {
  source: AssetSource | undefined;
  /** Pixel size of the full image. */
  image: Size;
  /** Region of the image that this crop is relative to (e.g. the feed crop for the grid crop). */
  baseRect?: CropRect;
  /** Target aspect (width / height). */
  aspect: number;
  value: CropRect;
  onChange: (rect: CropRect) => void;
  width: number;
  /** Read-only preview (e.g. grid crop locked to centre). */
  disabled?: boolean;
  /** Called when a drag starts / ends, e.g. to lock the parent ScrollView. */
  onActiveChange?: (active: boolean) => void;
}

function touchDistance(e: GestureResponderEvent): number | null {
  const t = e.nativeEvent.touches;
  if (t.length < 2) return null;
  const a = t[0]!;
  const b = t[1]!;
  return Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
}

/**
 * Pinch to zoom and drag to position a crop (SPECS §5). Works with touch on phones and with
 * the mouse plus the zoom buttons in the web preview. Shows a rule-of-thirds overlay.
 */
export function CropEditor({
  source,
  image,
  baseRect = FULL_RECT,
  aspect,
  value,
  onChange,
  width,
  disabled,
  onActiveChange,
}: CropEditorProps) {
  const { colors } = useTheme();
  const height = width / aspect;
  const base = regionSize(image, baseRect);

  // Gesture state lives in refs so the PanResponder is created once.
  const latest = useRef({ value, onChange, onActiveChange, base, aspect, width, height });
  latest.current = { value, onChange, onActiveChange, base, aspect, width, height };
  const start = useRef<{ rect: CropRect; distance: number | null; touches: number }>({
    rect: value,
    distance: null,
    touches: 0,
  });

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        latest.current.onActiveChange?.(true);
        start.current = { rect: latest.current.value, distance: touchDistance(e), touches: e.nativeEvent.touches.length };
      },
      onPanResponderMove: (e, g) => {
        const l = latest.current;
        const touches = e.nativeEvent.touches.length;
        if (touches !== start.current.touches) {
          // Finger added or lifted: restart from the current crop to avoid jumps.
          start.current = { rect: l.value, distance: touchDistance(e), touches };
          return;
        }
        const s = start.current;
        let next = s.rect;
        const dist = touchDistance(e);
        if (dist !== null && s.distance) {
          next = zoomCrop(next, l.base, l.aspect, dist / s.distance);
        } else {
          // Dragging the image right moves the crop window left.
          next = panCrop(next, (-g.dx / l.width) * s.rect.w, (-g.dy / l.height) * s.rect.h);
        }
        l.onChange(next);
      },
      onPanResponderRelease: () => latest.current.onActiveChange?.(false),
      onPanResponderTerminate: () => latest.current.onActiveChange?.(false),
    }),
  ).current;

  const zoom = (factor: number) => onChange(zoomCrop(value, base, aspect, factor));

  return (
    <View style={{ width }}>
      <View
        {...(disabled ? {} : responder.panHandlers)}
        style={[styles.frame, { width, height, backgroundColor: colors.gridPlaceholder }]}
      >
        <CroppedImage source={source} rect={composeRect(baseRect, value)} width={width} height={height} />
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {[1, 2].map((i) => (
            <View key={`v${i}`} style={[styles.lineV, { left: (width * i) / 3 }]} />
          ))}
          {[1, 2].map((i) => (
            <View key={`h${i}`} style={[styles.lineH, { top: (height * i) / 3 }]} />
          ))}
        </View>
      </View>
      {disabled ? null : (
        <View style={styles.tools}>
          <ToolButton icon="magnify-minus-outline" label="Zoom out" onPress={() => zoom(1 / 1.25)} />
          <ToolButton icon="magnify-plus-outline" label="Zoom in" onPress={() => zoom(1.25)} />
          <ToolButton icon="image-filter-center-focus" label="Reset" onPress={() => onChange(centeredCrop(base, aspect))} />
        </View>
      )}
    </View>
  );
}

function ToolButton({ icon, label, onPress }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={[styles.tool, { backgroundColor: colors.backgroundSubtler }]}
    >
      <MaterialCommunityIcons name={icon} size={20} color={colors.icon} />
    </Pressable>
  );
}

const line = 'rgba(255,255,255,0.45)';
const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
  lineV: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: line },
  lineH: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: line },
  tools: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, paddingTop: spacing.sm },
  tool: { padding: spacing.s6, borderRadius: radius.sm },
});
