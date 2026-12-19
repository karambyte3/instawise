import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { CroppedImage } from '@/components/media/CroppedImage';
import { gridThumbnailRect } from '@/domain/crop';
import { isOnInstagram, thumbnailAssetId } from '@/domain/grid';
import type { MediaAsset, Post } from '@/domain/types';
import { stillSource } from '@/media/resolveSource';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { grid, radius, spacing } from '@/theme/tokens';

interface ReorderGridProps {
  /** Pinned posts: shown first, not movable here (pin/unpin from the long-press menu). */
  pinned: Post[];
  /** Movable posts in their current order. */
  items: Post[];
  assets: Record<string, MediaAsset>;
  width: number;
  /** Ids that cannot be moved (being published). */
  lockedIds: Set<string>;
  onMove: (from: number, to: number) => void;
  /** True while a drag is active, so the parent can stop scrolling. */
  onDragActive: (active: boolean) => void;
}

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

/**
 * Reorder mode grid (SPECS §4): press and hold a post, then drag it to a new place (with a mouse,
 * just drag it). Near the top or bottom edge the page scrolls while dragging. Keyboard
 * and screen-reader alternative: select a post, then "Move earlier" / "Move later" (also offered
 * as accessibility actions on each cell).
 */
export function ReorderGrid({ pinned, items, assets, width, lockedIds, onMove, onDragActive }: ReorderGridProps) {
  const { colors } = useTheme();
  // The real width can be smaller than `width` (a web scrollbar takes space), so measure it;
  // otherwise three cells no longer fit in a row.
  const [measured, setMeasured] = useState<number | null>(null);
  const available = Math.min(width, measured ?? width);
  // Keep 2px spare: with browser zoom (e.g. 125%) the browser rounds cell widths to device
  // pixels, and an exact fit then pushes the third cell to the next row.
  const cellWidth = Math.floor(((available - 2 - grid.gap * (grid.columns - 1)) / grid.columns) * 100) / 100;
  const cellHeight = cellWidth / grid.cellAspectRatio;
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; from: number; hover: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const pan = useRef(new Animated.ValueXY()).current;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const metrics = useRef({ cellWidth, cellHeight });
  metrics.current = { cellWidth, cellHeight };

  const indexAt = (x: number, y: number) => {
    const { cellWidth: w, cellHeight: h } = metrics.current;
    const col = Math.min(grid.columns - 1, Math.max(0, Math.floor(x / (w + grid.gap))));
    const row = Math.max(0, Math.floor(y / (h + grid.gap)));
    return Math.min(itemsRef.current.length - 1, row * grid.columns + col);
  };
  const origin = (index: number) => {
    const { cellWidth: w, cellHeight: h } = metrics.current;
    return { x: (index % grid.columns) * (w + grid.gap), y: Math.floor(index / grid.columns) * (h + grid.gap) };
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        // Only take over once a post has been picked up by a long press.
        onStartShouldSetPanResponderCapture: () => dragRef.current !== null,
        onMoveShouldSetPanResponderCapture: () => dragRef.current !== null,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => dragTo(g.dx, g.dy),
        onPanResponderRelease: () => finish(),
        onPanResponderTerminate: () => finish(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  function dragTo(dx: number, dy: number) {
    const d = dragRef.current;
    if (!d) return;
    pan.setValue({ x: dx, y: dy });
    const start = origin(d.from);
    const { cellWidth: w, cellHeight: h } = metrics.current;
    const hover = indexAt(start.x + w / 2 + dx, start.y + h / 2 + dy);
    if (hover !== d.hover) {
      const next = { ...d, hover };
      dragRef.current = next;
      setDrag(next);
    }
  }

  function finish() {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    pan.setValue({ x: 0, y: 0 });
    onDragActive(false);
    if (d && d.hover !== d.from) onMove(d.from, d.hover);
  }

  /**
   * Web drag. Follows the pointer with DOM events (the web responder system ends a gesture on
   * scroll or selection events, which a drag in a scrolling page triggers). Positions are
   * measured against the grid's on-screen rectangle, so the page can scroll during a drag:
   * holding a post near the top or bottom edge scrolls the page (auto-scroll).
   */
  const gridRef = useRef<ComponentRef<typeof View>>(null);
  const web = useRef<{ grabX: number; grabY: number; clientX: number; clientY: number; frame: number | null } | null>(null);
  const suppressPress = useRef(false);

  const gridElement = () => gridRef.current as unknown as HTMLElement | null;

  /** Nearest scrolling ancestor of the grid, or the page itself. */
  const scroller = (): HTMLElement => {
    let el = gridElement()?.parentElement ?? null;
    while (el) {
      const { overflowY } = window.getComputedStyle(el);
      if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight) return el;
      el = el.parentElement;
    }
    return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
  };

  const updateWebDrag = () => {
    const d = dragRef.current;
    const w = web.current;
    const el = gridElement();
    if (!d || !w || !el) return;
    const rect = el.getBoundingClientRect();
    const x = w.clientX - rect.left - w.grabX;
    const y = w.clientY - rect.top - w.grabY;
    const start = origin(d.from);
    pan.setValue({ x: x - start.x, y: y - start.y });
    const { cellWidth: cw, cellHeight: ch } = metrics.current;
    const hover = indexAt(x + cw / 2, y + ch / 2);
    if (hover !== d.hover) {
      const next = { ...d, hover };
      dragRef.current = next;
      setDrag(next);
    }
  };

  const AUTO_SCROLL_EDGE = 72;
  const AUTO_SCROLL_MAX_SPEED = 18;
  const autoScroll = () => {
    const w = web.current;
    if (!w || !dragRef.current) return;
    const box = scroller();
    const isPage = box === document.scrollingElement || box === document.documentElement;
    const top = isPage ? 0 : box.getBoundingClientRect().top;
    const bottom = isPage ? window.innerHeight : box.getBoundingClientRect().bottom;
    let delta = 0;
    if (w.clientY < top + AUTO_SCROLL_EDGE) delta = -Math.ceil(((top + AUTO_SCROLL_EDGE - w.clientY) / AUTO_SCROLL_EDGE) * AUTO_SCROLL_MAX_SPEED);
    else if (w.clientY > bottom - AUTO_SCROLL_EDGE) delta = Math.ceil(((w.clientY - (bottom - AUTO_SCROLL_EDGE)) / AUTO_SCROLL_EDGE) * AUTO_SCROLL_MAX_SPEED);
    if (delta !== 0) {
      const before = box.scrollTop;
      box.scrollTop = before + Math.max(-AUTO_SCROLL_MAX_SPEED, Math.min(AUTO_SCROLL_MAX_SPEED, delta));
      if (box.scrollTop !== before) updateWebDrag();
    }
    w.frame = window.requestAnimationFrame(autoScroll);
  };

  const startWebDrag = (post: Post, index: number, clientX: number, clientY: number) => {
    const el = gridElement();
    if (!el || lockedIds.has(post.id) || dragRef.current) return;
    const rect = el.getBoundingClientRect();
    const start = origin(index);
    web.current = { grabX: clientX - rect.left - start.x, grabY: clientY - rect.top - start.y, clientX, clientY, frame: null };
    setSelected(post.id);
    const d = { id: post.id, from: index, hover: index };
    dragRef.current = d;
    setDrag(d);
    pan.setValue({ x: 0, y: 0 });
    onDragActive(true);

    const listeners: [string, EventListener][] = [];
    const on = (type: string, fn: EventListener, options?: AddEventListenerOptions) => {
      window.addEventListener(type, fn, options);
      listeners.push([type, fn]);
    };
    const follow = (x: number, y: number) => {
      if (!web.current) return;
      web.current.clientX = x;
      web.current.clientY = y;
      updateWebDrag();
    };
    const stop = () => {
      listeners.forEach(([type, fn]) => window.removeEventListener(type, fn));
      if (web.current?.frame) window.cancelAnimationFrame(web.current.frame);
      web.current = null;
      suppressPress.current = true;
      setTimeout(() => (suppressPress.current = false), 0);
      finish();
    };
    // Touch: touch events, so the page does not scroll while dragging (non-passive).
    on('touchmove', ((ev: TouchEvent) => {
      ev.preventDefault();
      const t = ev.touches[0];
      if (t) follow(t.clientX, t.clientY);
    }) as EventListener, { passive: false });
    on('touchend', stop);
    on('touchcancel', stop);
    // Mouse and pen.
    on('pointermove', ((ev: PointerEvent) => {
      if (ev.pointerType !== 'touch') follow(ev.clientX, ev.clientY);
    }) as EventListener);
    on('pointerup', ((ev: PointerEvent) => {
      if (ev.pointerType !== 'touch') stop();
    }) as EventListener);
    // Browsers start a native image drag otherwise, which cancels the pointer.
    on('dragstart', (ev) => ev.preventDefault());
    web.current.frame = window.requestAnimationFrame(autoScroll);
  };

  /**
   * Web mouse and pen: dragging starts as soon as the pointer moves with the button held, no
   * long press needed (touch keeps press-and-hold so the page can still scroll).
   */
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = gridElement();
    if (!el) return;
    const DRAG_THRESHOLD = 6;
    let pending: { index: number; x: number; y: number } | null = null;
    const onDown = (ev: PointerEvent) => {
      if (ev.pointerType === 'touch' || ev.button !== 0 || dragRef.current) return;
      const rect = el.getBoundingClientRect();
      const { cellWidth: cw, cellHeight: ch } = metrics.current;
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      const col = Math.floor(x / (cw + grid.gap));
      const row = Math.floor(y / (ch + grid.gap));
      const index = row * grid.columns + col;
      if (col < 0 || col >= grid.columns || row < 0 || index >= itemsRef.current.length) return;
      pending = { index, x: ev.clientX, y: ev.clientY };
    };
    const onMove = (ev: PointerEvent) => {
      if (!pending || ev.pointerType === 'touch') return;
      if (Math.hypot(ev.clientX - pending.x, ev.clientY - pending.y) < DRAG_THRESHOLD) return;
      const { index, x, y } = pending;
      pending = null;
      const post = itemsRef.current[index];
      if (!post) return;
      startWebDrag(post, index, x, y);
      if (web.current) {
        web.current.clientX = ev.clientX;
        web.current.clientY = ev.clientY;
        updateWebDrag();
      }
    };
    const onUp = () => {
      pending = null;
    };
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickUp = (post: Post, index: number, e: GestureResponderEvent) => {
    if (lockedIds.has(post.id)) return;
    if (Platform.OS === 'web') {
      const { pageX, pageY } = e.nativeEvent;
      startWebDrag(post, index, pageX - window.scrollX, pageY - window.scrollY);
      return;
    }
    setSelected(post.id);
    const d = { id: post.id, from: index, hover: index };
    dragRef.current = d;
    setDrag(d);
    pan.setValue({ x: 0, y: 0 });
    onDragActive(true);
  };

  const shown = drag ? move(items, drag.from, drag.hover) : items;
  const selectedIndex = selected ? items.findIndex((p) => p.id === selected) : -1;
  const step = (delta: number) => {
    if (selectedIndex < 0) return;
    const to = selectedIndex + delta;
    if (to < 0 || to >= items.length) return;
    onMove(selectedIndex, to);
  };

  const cell = (post: Post, key: string, extra?: object) => {
    const asset = assets[thumbnailAssetId(post) ?? ''];
    return (
      <View key={key} style={[{ width: cellWidth, height: cellHeight, backgroundColor: colors.gridPlaceholder }, extra]}>
        {asset ? (
          <CroppedImage source={stillSource(asset)} rect={gridThumbnailRect(post, asset)} width={cellWidth} height={cellHeight} />
        ) : null}
      </View>
    );
  };

  const dragged = drag ? items[drag.from] : undefined;
  const floatOrigin = drag ? origin(drag.from) : { x: 0, y: 0 };

  return (
    <View style={styles.wrap} onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}>
      {pinned.length > 0 ? (
        <>
          <View style={[styles.grid, { gap: grid.gap }]}>
            {pinned.map((p) => (
              <View key={p.id}>
                {cell(p, p.id, styles.dim)}
                <MaterialCommunityIcons name="pin" size={18} color={colors.onMedia} style={styles.pin} />
              </View>
            ))}
          </View>
          <AppText variant="footnote" color="textSubtle" style={styles.note}>
            Pinned posts stay on top. Unpin them from the long-press menu to move them.
          </AppText>
        </>
      ) : null}

      <View
        ref={gridRef}
        style={[styles.grid, { gap: grid.gap }, drag && styles.noTouchScroll]}
        {...(Platform.OS === 'web' ? {} : responder.panHandlers)}
      >
        {shown.map((post, index) => {
          const isDragged = drag?.id === post.id;
          const isSelected = selected === post.id;
          const locked = lockedIds.has(post.id);
          return (
            <Pressable
              key={post.id}
              onPress={() => {
                if (suppressPress.current) return;
                setSelected(isSelected ? null : post.id);
              }}
              onLongPress={(e) => pickUp(post, items.findIndex((p) => p.id === post.id), e)}
              delayLongPress={250}
              accessibilityRole="button"
              accessibilityLabel={`${post.origin === 'planned' ? 'Planned post' : 'Post'} ${index + 1} of ${shown.length}${locked ? ', being published' : ''}`}
              accessibilityState={{ selected: isSelected, disabled: locked }}
              accessibilityActions={[
                { name: 'moveEarlier', label: 'Move earlier' },
                { name: 'moveLater', label: 'Move later' },
              ]}
              onAccessibilityAction={(e) => {
                const from = items.findIndex((p) => p.id === post.id);
                const to = from + (e.nativeEvent.actionName === 'moveEarlier' ? -1 : 1);
                if (!locked && to >= 0 && to < items.length) onMove(from, to);
              }}
              style={styles.cellWrap}
            >
              {cell(post, post.id, isDragged ? styles.placeholder : undefined)}
              {isSelected && !isDragged ? <View pointerEvents="none" style={[styles.selected, { borderColor: colors.textTag }]} /> : null}
              {locked ? (
                <View pointerEvents="none" style={[styles.badge, { backgroundColor: colors.overlayScrim }]}>
                  <MaterialCommunityIcons name="lock-outline" size={12} color={colors.onMedia} />
                </View>
              ) : isOnInstagram(post) ? (
                <View pointerEvents="none" style={[styles.badge, { backgroundColor: colors.overlayScrim }]}>
                  <AppText variant="caption1" style={{ color: colors.onMedia }}>
                    Published
                  </AppText>
                </View>
              ) : null}
            </Pressable>
          );
        })}
        {dragged ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.floating,
              { left: floatOrigin.x, top: floatOrigin.y, transform: pan.getTranslateTransform() },
            ]}
          >
            {cell(dragged, 'floating')}
          </Animated.View>
        ) : null}
      </View>

      <View style={styles.toolbar}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: selectedIndex <= 0 }}
          disabled={selectedIndex <= 0}
          onPress={() => step(-1)}
          style={[styles.toolButton, { backgroundColor: colors.backgroundSubtler, opacity: selectedIndex <= 0 ? 0.4 : 1 }]}
        >
          <AppText variant="bodyStrong">Move earlier</AppText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: selectedIndex < 0 || selectedIndex >= items.length - 1 }}
          disabled={selectedIndex < 0 || selectedIndex >= items.length - 1}
          onPress={() => step(1)}
          style={[
            styles.toolButton,
            {
              backgroundColor: colors.backgroundSubtler,
              opacity: selectedIndex < 0 || selectedIndex >= items.length - 1 ? 0.4 : 1,
            },
          ]}
        >
          <AppText variant="bodyStrong">Move later</AppText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, userSelect: 'none' } as object,
  grid: { flexDirection: 'row', flexWrap: 'wrap', position: 'relative' },
  cellWrap: { userSelect: 'none' } as object,
  dim: { opacity: 0.6 },
  noTouchScroll: { touchAction: 'none' } as object,
  pin: { position: 'absolute', top: spacing.s6, right: spacing.s6, transform: [{ rotate: '45deg' }] },
  note: { paddingHorizontal: spacing.lg },
  placeholder: { opacity: 0.25 },
  selected: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 3 },
  badge: {
    position: 'absolute',
    left: spacing.xs,
    bottom: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  floating: { position: 'absolute', opacity: 0.9, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, elevation: 6 },
  toolbar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  toolButton: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.sm },
});
