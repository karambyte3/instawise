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

    // Keys and sizes of the app's bundled placeholders (src/mock/assets.ts in the app).
    const asset = (key: string, width: number, height: number) =>
      tx.mediaAsset.create({
        data: {
          ownerId: user.id,
          kind: 'image',
          role: 'source',
          objectKey: `fixtures/${user.id}/${key}.jpg`,
          mimeType: 'image/jpeg',
          width,
          height,
          uploadState: 'verified',
        },
      });
    const avatar = await asset('avatar', 320, 320);
    const a1 = await asset('m01', 540, 675);
    const a2 = await asset('m02', 540, 540);
    const a3 = await asset('m03', 540, 283);
    const a4 = await asset('m04', 540, 720);
    const a5 = await asset('m10', 540, 720);
    await tx.profile.update({
      where: { id: profile.id },
      data: { metadata: { ...(profile.metadata as object), avatarAssetId: avatar.id } },
    });

    const base = { ownerId: user.id, profileId: profile.id };
    // Demo dates are relative to today so the publishing worker never sees them as overdue.
    const inDays = (d: number) => new Date(Math.floor(Date.now() / 86_400_000 + d) * 86_400_000 + 17 * 3_600_000);
    const draft = await tx.post.create({
      data: { ...base, origin: 'planned', status: 'draft', kind: 'photo', mediaIds: [a1.id] },
    });
    await tx.post.create({
      data: {
        ...base, origin: 'planned', status: 'scheduled', kind: 'carousel', mediaIds: [a2.id, a3.id],
        caption: 'Winter light', scheduledAt: inDays(14), timezone: 'Europe/Sofia',
      },
    });
    await tx.post.create({
      data: {
        ...base, origin: 'planned', status: 'scheduled', kind: 'photo', mediaIds: [a4.id],
        scheduledAt: inDays(10), timezone: 'Europe/Sofia',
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
