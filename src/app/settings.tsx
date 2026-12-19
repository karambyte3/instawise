import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { startInstagramLogin } from '@/components/auth/LoginScreen';
import { Button } from '@/components/common/Button';
import { confirmAction, notify } from '@/components/common/dialogs';
import { isSimulated, resetImportedOrder, restoreOriginalOrder } from '@/domain/grid';
import type { ProfileLink } from '@/domain/types';
import { plannerApi } from '@/api/planner';
import { useInstallState } from '@/pwa/install';
import { currentPushEndpoint, disablePush, enablePush, pushSupport } from '@/pwa/push';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

const MAX_WIDTH = 430;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Settings from the hamburger menu (SPECS §9). */
export default function SettingsScreen() {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(windowWidth, MAX_WIDTH);
  const profile = usePlannerStore((s) => s.profile);
  const variant = usePlannerStore((s) => s.gridVariant);
  const logout = usePlannerStore((s) => s.logout);
  const refresh = usePlannerStore((s) => s.refresh);
  const updateGrid = usePlannerStore((s) => s.updateGrid);
  const connection = usePlannerStore((s) => s.connection);
  const syncInstagram = usePlannerStore((s) => s.syncInstagram);
  const disconnectInstagram = usePlannerStore((s) => s.disconnectInstagram);
  const [refreshing, setRefreshing] = useState(false);
  const unread = usePlannerStore((s) => s.unreadNotifications);

  // Connected accounts re-import from Instagram; the demo account only reloads (SPECS §9).
  const doRefresh = async () => {
    setRefreshing(true);
    try {
      if (connection === 'connected') await syncInstagram();
      else await refresh();
    } catch (e) {
      notify('Could not refresh', errorText(e));
    } finally {
      setRefreshing(false);
    }
  };
  const connectionText: Record<typeof connection, string> = {
    none: 'Demo account (development only)',
    connected: 'Connected to Instagram',
    needs_reconnect: 'Instagram access expired: reconnect to keep publishing',
    disconnected: 'Disconnected from Instagram: scheduled posts will not publish',
  };
  const disconnect = () =>
    confirmAction(
      'Disconnect Instagram?',
      'The app forgets its access to your account, so scheduled posts will not publish. Your plans and media stay. Logging out is different: it only ends this session.',
      'Disconnect',
      () => disconnectInstagram().catch((e) => notify('Could not disconnect', errorText(e))),
    );

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.column, { width }]}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="chevron-back" size={28} color={colors.icon} />
          </Pressable>
          <AppText variant="title3" accessibilityRole="header">
            Settings
          </AppText>
          <View style={styles.side} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <Section title="ACCOUNT">
            <AppText variant="bodyStrong">@{profile.username}</AppText>
            <AppText color={connection === 'connected' || connection === 'none' ? 'textSubtle' : 'notification'}>
              {connectionText[connection]}
            </AppText>
            {profile.lastSyncedAt ? (
              <AppText variant="footnote" color="textSubtle">
                Last imported {new Date(profile.lastSyncedAt).toLocaleString()}
                {profile.syncState === 'failed' ? ' (last import failed)' : ''}
              </AppText>
            ) : null}
            <Button
              label={refreshing ? 'Refreshing…' : connection === 'connected' ? 'Refresh from Instagram' : 'Refresh'}
              busy={refreshing}
              onPress={doRefresh}
            />
            {connection === 'needs_reconnect' || connection === 'disconnected' ? (
              <Button label="Reconnect Instagram" primary onPress={startInstagramLogin} />
            ) : null}
            {connection === 'connected' ? <Button label="Disconnect Instagram" onPress={disconnect} /> : null}
          </Section>

          <ManualFields />

          <Section title="PLAN">
            <LinkRow label="Calendar" icon="calendar-outline" href="/calendar" />
            <LinkRow label="Highlights" icon="albums-outline" href="/highlights" />
            <LinkRow label={`Archive (${variant.archivedPostIds.length})`} icon="archive-outline" href="/archive" />
            <LinkRow label="Reorder grid" icon="grid-outline" href="/reorder" />
            <LinkRow label="Match Instagram order" icon="swap-vertical-outline" href="/reorder?mode=instagram" />
            {variant.originalImportedOrder ? (
              <Button
                label="Use date order for Instagram posts"
                onPress={() => updateGrid(resetImportedOrder(variant)).catch((e) => notify('Could not save', errorText(e)))}
              />
            ) : null}
            {isSimulated(variant) ? (
              <Button
                label="Restore original order"
                onPress={() => updateGrid(restoreOriginalOrder(variant)).catch((e) => notify('Could not save', errorText(e)))}
              />
            ) : null}
          </Section>

          <Section title="NOTIFICATIONS">
            <LinkRow label={unread > 0 ? `Notifications (${unread} new)` : 'Notifications'} icon="notifications-outline" href="/notifications" />
            <PushSetting />
          </Section>

          <Section title="STORAGE">
            <Button
              label="Clear image cache"
              onPress={async () => {
                await Promise.all([Image.clearMemoryCache(), Image.clearDiskCache()]);
                notify('Cache cleared', 'Your planned posts and their media are kept.');
              }}
            />
            <AppText variant="footnote" color="textSubtle">
              Frees space on this device. Your planned posts and their media are kept.
            </AppText>
          </Section>

          <Section title="APPEARANCE">
            <AppText color="textSubtle">Light and dark follow your system setting.</AppText>
          </Section>

          <InstallSection />

          <Section title="SESSION">
            <Button label="Log out" onPress={logout} accessibilityHint="Ends this session on this device. Scheduled posts still publish." />
            <AppText variant="footnote" color="textSubtle">
              Logging out ends this session only. Scheduled posts still publish.
            </AppText>
            <Button label="Delete account" disabled />
            <AppText variant="footnote" color="textSubtle">
              Account deletion will be available before the private beta.
            </AppText>
          </Section>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText variant="footnote" color="textSubtle" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

function LinkRow({ label, icon, href }: { label: string; icon: keyof typeof Ionicons.glyphMap; href: Href }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push(href)} style={styles.linkRow}>
      <Ionicons name={icon} size={22} color={colors.icon} />
      <AppText style={styles.flex}>{label}</AppText>
      <Ionicons name="chevron-forward" size={18} color={colors.iconSubtle} />
    </Pressable>
  );
}

/** Fields Instagram does not expose (SPECS §3): set by hand and marked as such. */
function ManualFields() {
  const { colors } = useTheme();
  const profile = usePlannerStore((s) => s.profile);
  const updateProfileFields = usePlannerStore((s) => s.updateProfileFields);
  const [category, setCategory] = useState(profile.category);
  const [links, setLinks] = useState<ProfileLink[]>(profile.links);
  const [saving, setSaving] = useState(false);
  const changed = category !== profile.category || JSON.stringify(links) !== JSON.stringify(profile.links);
  const inputStyle = [styles.input, { color: colors.text, borderColor: colors.borderSubtler }];

  const save = async () => {
    const cleaned = links.filter((l) => l.url.trim()).map((l) => ({ title: l.title.trim() || l.url.trim(), url: l.url.trim() }));
    if (cleaned.some((l) => !/^https?:\/\//i.test(l.url))) {
      return notify('Check the links', 'Links must start with https:// or http://.');
    }
    setSaving(true);
    try {
      await updateProfileFields({ category: category.trim(), links: cleaned });
    } catch (e) {
      notify('Could not save', errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section title="PROFILE (SET BY HAND)">
      <AppText variant="footnote" color="textSubtle">
        Instagram does not share these with apps, so they are set here and only change the preview.
      </AppText>
      <TextInput
        value={category}
        onChangeText={setCategory}
        placeholder="Category, e.g. Photographer"
        placeholderTextColor={colors.textSubtle}
        accessibilityLabel="Category"
        maxLength={60}
        style={inputStyle}
      />
      {links.map((link, i) => (
        <View key={i} style={styles.linkEdit}>
          <TextInput
            value={link.title}
            onChangeText={(title) => setLinks(links.map((l, j) => (j === i ? { ...l, title } : l)))}
            placeholder="Title"
            placeholderTextColor={colors.textSubtle}
            accessibilityLabel={`Link ${i + 1} title`}
            maxLength={60}
            style={[inputStyle, styles.linkTitle]}
          />
          <TextInput
            value={link.url}
            onChangeText={(url) => setLinks(links.map((l, j) => (j === i ? { ...l, url } : l)))}
            placeholder="https://"
            placeholderTextColor={colors.textSubtle}
            accessibilityLabel={`Link ${i + 1} address`}
            autoCapitalize="none"
            keyboardType="url"
            style={[inputStyle, styles.flex]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove link ${i + 1}`}
            onPress={() => setLinks(links.filter((_, j) => j !== i))}
            hitSlop={6}
          >
            <Ionicons name="close" size={20} color={colors.icon} />
          </Pressable>
        </View>
      ))}
      {links.length < 5 ? (
        <Pressable accessibilityRole="button" onPress={() => setLinks([...links, { title: '', url: '' }])}>
          <AppText variant="bodyStrong" color="textTag">
            Add link
          </AppText>
        </Pressable>
      ) : null}
      <Button label={saving ? 'Saving…' : 'Save profile fields'} primary disabled={!changed} busy={saving} onPress={save} />
    </Section>
  );
}

const INSTALL_TEXT = {
  ios: 'In Safari, tap Share, then “Add to Home Screen”.',
  manual: 'Use your browser menu to install this app or add it to your home screen, if your browser supports it.',
} as const;

/** Optional home-screen installation (SPECS §1, §10). The app works the same in the browser. */
function InstallSection() {
  const install = useInstallState();
  if (install.kind === 'unavailable' || install.kind === 'installed') return null;
  return (
    <Section title="INSTALL">
      <AppText color="textSubtle">Optional: add the app to your home screen to open it like any other app.</AppText>
      {install.kind === 'prompt' && install.prompt ? (
        <Button label="Install app" onPress={install.prompt} />
      ) : (
        <AppText>{INSTALL_TEXT[install.kind]}</AppText>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center' },
  column: { flex: 1 },
  flex: { flex: 1 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  side: { width: 28 },
  body: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xl * 2 },
  section: { gap: spacing.md },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  input: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, fontSize: 14 },
  linkEdit: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  linkTitle: { width: 90 },
});

/**
 * Optional Web Push (SPECS §7): offered only when the server has push keys and the browser
 * supports it; the permission prompt appears only after the user taps. The in-app history works
 * either way, and publishing never depends on push.
 */
function PushSetting() {
  const [state, setState] = useState<'loading' | 'off' | 'on' | 'server-off'>('loading');
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const support = pushSupport();

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const info = await plannerApi.pushInfo();
        const endpoint = await currentPushEndpoint();
        if (!alive) return;
        setPublicKey(info.publicKey);
        setState(!info.enabled ? 'server-off' : endpoint && info.subscriptions > 0 ? 'on' : 'off');
      } catch {
        if (alive) setState('server-off');
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (state === 'loading') return null;
  if (state === 'server-off') {
    return (
      <AppText variant="footnote" color="textSubtle">
        Results appear in Notifications above. Push notifications are not set up on this server.
      </AppText>
    );
  }
  if (support === 'needs-install') {
    return (
      <AppText variant="footnote" color="textSubtle">
        To get push notifications on iPhone, add the app to your Home Screen first, then turn them on here.
      </AppText>
    );
  }
  if (support === 'unsupported') {
    return (
      <AppText variant="footnote" color="textSubtle">
        This browser does not support push notifications. Results still appear in Notifications above.
      </AppText>
    );
  }
  if (support === 'denied') {
    return (
      <AppText variant="footnote" color="textSubtle">
        Notifications are blocked for this site in your browser settings. Results still appear in Notifications above.
      </AppText>
    );
  }
  const toggle = async () => {
    setBusy(true);
    try {
      if (state === 'on') {
        const endpoint = await disablePush();
        if (endpoint) await plannerApi.unsubscribePush(endpoint);
        setState('off');
      } else {
        const sub = publicKey ? await enablePush(publicKey) : null;
        if (!sub) {
          notify('Push notifications', 'Permission was not given. Results still appear in Notifications.');
          return;
        }
        await plannerApi.subscribePush({ ...sub, userAgent: navigator.userAgent.slice(0, 300) });
        setState('on');
      }
    } catch (e) {
      notify('Push notifications', errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button label={state === 'on' ? 'Turn off push on this device' : 'Turn on push on this device'} busy={busy} onPress={toggle} />
      <AppText variant="footnote" color="textSubtle">
        Push tells you when a post is published or fails. Publishing runs on the server either way.
      </AppText>
    </>
  );
}
