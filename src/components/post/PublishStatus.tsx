import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/common/Button';
import { confirmAction, notify } from '@/components/common/dialogs';
import type { Post } from '@/domain/types';
import { usePlannerStore } from '@/store/plannerStore';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const PUBLISH_NOW_TEXT =
  'The post goes to Instagram right away and its date becomes now. Once publishing has started it cannot be cancelled.';

/** Asks for confirmation, then publishes now (SPECS §7: publish now requires explicit confirmation). */
export function confirmPublishNow(postId: string, publishNow: (id: string) => Promise<void>) {
  confirmAction('Publish now?', PUBLISH_NOW_TEXT, 'Publish now', () => publishNow(postId).catch((e) => notify('Could not publish', errorText(e))), {
    destructive: false,
  });
}

/**
 * Publishing state of a planned post (SPECS §7): publishing, failed with the reason and Retry,
 * a match to confirm (§8), or published. Shown on the post screen.
 */
export function PublishStatus({ post }: { post: Post }) {
  const { colors } = useTheme();
  const retryPublish = usePlannerStore((s) => s.retryPublish);
  const publishNow = usePlannerStore((s) => s.publishNow);
  const resolveMatch = usePlannerStore((s) => s.resolveMatch);
  const connection = usePlannerStore((s) => s.connection);
  const candidate = usePlannerStore((s) => (post.matchCandidateId ? s.posts.find((p) => p.id === post.matchCandidateId) : undefined));
  const [busy, setBusy] = useState(false);
  if (post.origin !== 'planned' || post.status === 'removed') return null;

  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify('Could not save', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  let title: string;
  let body: string | null = null;
  let tone: 'info' | 'error' = 'info';
  const actions: ReactNode[] = [];

  if (post.matchState === 'pending') {
    tone = 'error';
    title = 'Already on Instagram?';
    body = `A new Instagram post${candidate?.caption ? ` ("${candidate.caption.slice(0, 60)}")` : ''} looks like this one. It will not be published automatically until you answer.`;
    if (candidate) {
      actions.push(
        <Button key="view" label="View Instagram post" onPress={() => router.push({ pathname: '/post/[id]', params: { id: candidate.id } })} />,
      );
    }
    actions.push(
      <Button key="same" primary label="Same post" busy={busy} onPress={run(() => resolveMatch(post.id, true))} />,
      <Button key="diff" label="Different post" busy={busy} onPress={run(() => resolveMatch(post.id, false))} />,
    );
  } else if (post.status === 'publishing') {
    title = 'Publishing…';
    body = 'Instagram is processing the post. This page updates by itself; you can close the app.';
  } else if (post.status === 'failed') {
    tone = 'error';
    title = 'Not published';
    body = post.publishError ?? 'Publishing failed.';
    if (connection === 'connected') {
      actions.push(<Button key="retry" primary label="Retry" busy={busy} onPress={run(() => retryPublish(post.id))} />);
    }
  } else if (post.status === 'published') {
    title = post.remoteId ? 'Published on Instagram' : 'Marked as published';
    body = post.publishedAt ? new Date(post.publishedAt).toLocaleString() : null;
  } else if (post.status === 'scheduled') {
    title = 'Scheduled';
    body = 'It will be published automatically at the scheduled time, even if your phone is off.';
    if (connection === 'connected') actions.push(<Button key="now" label="Publish now" busy={busy} onPress={() => confirmPublishNow(post.id, publishNow)} />);
  } else {
    title = 'Draft';
    body = 'No date: it will not be published until you set one or publish it now.';
    if (connection === 'connected') actions.push(<Button key="now" label="Publish now" busy={busy} onPress={() => confirmPublishNow(post.id, publishNow)} />);
  }

  return (
    <View
      accessibilityRole="summary"
      style={[styles.box, { backgroundColor: colors.background, borderColor: tone === 'error' ? colors.notification : colors.backgroundSubtler }]}
    >
      <AppText variant="bodyStrong" style={tone === 'error' ? { color: colors.notification } : undefined}>
        {title}
      </AppText>
      {body ? <AppText color="textSubtle">{body}</AppText> : null}
      {actions.length ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginHorizontal: spacing.lg, marginVertical: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, gap: spacing.xs },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
