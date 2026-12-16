import type { GridVariant, Highlight, Post, Profile } from '@/domain/types';

/** Manual-mode mock profile (no Instagram connection). Every field is local. */
export const mockProfile: Profile = {
  id: 'profile-1',
  instagramAccountId: null,
  username: 'stefan.photo',
  displayName: 'Stefan',
  biography: 'Landscape & street photography\nSofia, Bulgaria',
  category: 'Photographer',
  links: [
    { title: 'portfolio.example', url: 'https://portfolio.example' },
    { title: 'prints.example', url: 'https://prints.example' },
  ],
  avatarAssetId: 'avatar',
  followersCount: 1284,
  followingCount: 312,
  mediaCount: 12,
  accountType: 'MANUAL',
  fieldSources: {
    username: 'manual',
    displayName: 'manual',
    biography: 'manual',
    category: 'manual',
    links: 'manual',
    followersCount: 'manual',
    followingCount: 'manual',
    mediaCount: 'manual',
  },
};

export const mockHighlights: Highlight[] = [
  { id: 'h1', profileId: 'profile-1', title: 'Mountains', coverAssetId: 'm04', order: 0 },
  { id: 'h2', profileId: 'profile-1', title: 'Sea', coverAssetId: 'm08', order: 1 },
  { id: 'h3', profileId: 'profile-1', title: 'Street', coverAssetId: 'm06', order: 2 },
];

const base = { profileId: 'profile-1' } as const;

/**
 * Mock posts. "Imported" ones stand in for posts that will later come from the API (step 4).
 */
export const mockPosts: Post[] = [
  // Planned, unscheduled
  { ...base, id: 'p-draft-1', origin: 'planned', status: 'draft', kind: 'photo', mediaIds: ['m01'] },
  // Planned, scheduled (Europe/Sofia evenings)
  {
    ...base, id: 'p-sched-3', origin: 'planned', status: 'scheduled', kind: 'carousel',
    mediaIds: ['m02', 'm03', 'm05'], scheduledAt: '2026-12-12T17:00:00Z', timezone: 'Europe/Sofia',
  },
  {
    ...base, id: 'p-sched-2', origin: 'planned', status: 'scheduled', kind: 'reel',
    mediaIds: ['m07'], coverAssetId: 'm07', scheduledAt: '2026-12-10T17:00:00Z', timezone: 'Europe/Sofia',
  },
  {
    ...base, id: 'p-sched-1', origin: 'planned', status: 'scheduled', kind: 'photo',
    mediaIds: ['m09'], scheduledAt: '2026-12-08T17:00:00Z', timezone: 'Europe/Sofia',
  },
  // Imported (mock)
  ...[10, 11, 12, 13, 14, 15, 16, 17, 18].map((n, i): Post => ({
    ...base,
    id: `i-${n}`,
    origin: 'imported',
    status: 'published',
    kind: n === 12 ? 'carousel' : n === 15 ? 'reel' : 'photo',
    mediaIds: n === 12 ? ['m12', 'm13'] : [`m${n}`],
    publishedAt: new Date(Date.UTC(2026, 10, 30 - i * 3, 18)).toISOString(),
    isSharedToFeed: true,
  })),
  {
    ...base, id: 'i-reel-only', origin: 'imported', status: 'published', kind: 'reel',
    mediaIds: ['m06'], publishedAt: '2026-11-15T18:00:00Z', isSharedToFeed: false,
  },
];

export const mockGridVariant: GridVariant = {
  id: 'variant-default',
  profileId: 'profile-1',
  pinnedPostIds: ['i-16'],
  archivedPostIds: [],
  unscheduledOrder: ['p-draft-1'],
  originalImportedOrder: null,
};
