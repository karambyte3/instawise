import type { PrismaService } from '../prisma/prisma.service.js';

/**
 * Demo data for the dev-only fixture login (SPECS OQ-21), mirroring the app's
 * src/mock data. Each fixture key is an independent user with its own profile.
 * Media object keys point at bundled placeholder images, not real uploads.
 */
export async function ensureDevFixtureUser(prisma: PrismaService, fixtureKey: string): Promise<string> {
  const existing = await prisma.user.findUnique({ where: { devFixtureKey: fixtureKey }, select: { id: true } });
  if (existing) return existing.id;

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { devFixtureKey: fixtureKey } });
    const profile = await tx.profile.create({
      data: {
        ownerId: user.id,
        metadata: {
          username: `${fixtureKey}.photo`,
          displayName: fixtureKey[0].toUpperCase() + fixtureKey.slice(1),
          biography: 'Landscape & street photography\nSofia, Bulgaria',
          category: 'Photographer',
          links: [{ title: 'portfolio.example', url: 'https://portfolio.example' }],
          followersCount: 1284,
          followingCount: 312,
          mediaCount: 4,
          accountType: 'CREATOR',
        },
        fieldSources: { category: 'manual', links: 'manual' },
        syncState: 'fixture',
      },
    });

    const asset = (n: number) =>
      tx.mediaAsset.create({
        data: {
          ownerId: user.id,
          kind: 'image',
          role: 'source',
          objectKey: `fixtures/${user.id}/photo-${String(n).padStart(2, '0')}.jpg`,
          mimeType: 'image/jpeg',
          width: 1080,
          height: 1350,
          uploadState: 'verified',
        },
      });
    const [a1, a2, a3, a4, a5] = await Promise.all([1, 2, 3, 9, 10].map(asset));

    const base = { ownerId: user.id, profileId: profile.id };
    const draft = await tx.post.create({
      data: { ...base, origin: 'planned', status: 'draft', kind: 'photo', mediaIds: [a1.id] },
    });
    await tx.post.create({
      data: {
        ...base, origin: 'planned', status: 'scheduled', kind: 'carousel', mediaIds: [a2.id, a3.id],
        caption: 'Winter light', scheduledAt: new Date('2026-12-12T17:00:00Z'), timezone: 'Europe/Sofia',
      },
    });
    await tx.post.create({
      data: {
        ...base, origin: 'planned', status: 'scheduled', kind: 'photo', mediaIds: [a4.id],
        scheduledAt: new Date('2026-12-08T17:00:00Z'), timezone: 'Europe/Sofia',
      },
    });
    await tx.post.create({
      data: {
        ...base, origin: 'imported', status: 'published', kind: 'photo', mediaIds: [a5.id],
        remoteId: `fixture-${fixtureKey}-1`, publishedAt: new Date('2026-11-30T18:00:00Z'), isSharedToFeed: true,
      },
    });
    await tx.gridVariant.create({
      data: { ownerId: user.id, profileId: profile.id, unscheduledOrder: [draft.id] },
    });
    await tx.highlight.create({
      data: { ownerId: user.id, profileId: profile.id, title: 'Mountains', coverAssetId: a4.id, sortOrder: 0 },
    });
    return user.id;
  });
}
