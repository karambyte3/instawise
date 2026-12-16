import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';

import type { MediaAsset, Profile } from '@/domain/types';
import { imageSource, stillSource } from '@/media/resolveSource';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

const AVATAR = 86;

function formatCount(n: number) {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${+(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('en-US');
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat}>
      <AppText variant="title3">{formatCount(value)}</AppText>
      <AppText variant="body">{label}</AppText>
    </View>
  );
}

export function ProfileHeader({ profile, avatar }: { profile: Profile; avatar?: MediaAsset }) {
  const { colors } = useTheme();
  const [firstLink, ...moreLinks] = profile.links;

  return (
    <View style={styles.container}>
      <View style={styles.infoRow}>
        <Image
          source={imageSource(stillSource(avatar))}
          style={[styles.avatar, { backgroundColor: colors.backgroundSubtler }]}
          contentFit="cover"
        />
        <View style={styles.infoRight}>
          <AppText variant="headline" numberOfLines={1}>
            {profile.displayName}
          </AppText>
          <View style={styles.stats}>
            <Stat value={profile.mediaCount} label="posts" />
            <Stat value={profile.followersCount} label="followers" />
            <Stat value={profile.followingCount} label="following" />
          </View>
        </View>
      </View>

      <View style={styles.bio}>
        {profile.category ? (
          <AppText variant="body" color="textSubtle">
            {profile.category}
          </AppText>
        ) : null}
        {profile.biography ? <AppText variant="body">{profile.biography}</AppText> : null}
        {firstLink ? (
          <View style={styles.linkRow}>
            <Ionicons name="link" size={16} color={colors.icon} style={styles.linkIcon} />
            <AppText variant="bodyStrong" numberOfLines={1}>
              {firstLink.title}
              {moreLinks.length > 0 ? ` and ${moreLinks.length} more` : ''}
            </AppText>
          </View>
        ) : null}
      </View>

      <View style={styles.buttons}>
        {['Edit profile', 'Share profile'].map((label) => (
          <Pressable
            key={label}
            style={[styles.button, { backgroundColor: colors.backgroundSubtler }]}
            accessibilityRole="button"
          >
            <AppText variant="headline">{label}</AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.md, gap: spacing.md },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xs },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 },
  infoRight: { flex: 1, gap: spacing.s6 },
  stats: { flexDirection: 'row', justifyContent: 'space-between', paddingRight: spacing.lg },
  stat: { alignItems: 'flex-start' },
  bio: { gap: spacing.xxs },
  linkRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xxs },
  linkIcon: { transform: [{ rotate: '-45deg' }], marginRight: spacing.xs },
  buttons: { flexDirection: 'row', gap: spacing.s6 },
  button: {
    flex: 1,
    height: 32,
    borderRadius: radius.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
