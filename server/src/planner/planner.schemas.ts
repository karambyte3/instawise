import { z } from 'zod';

/** Request bodies for the planner API (typed DTO validation, SPECS §10). */

const rect = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().gt(0).max(1),
  h: z.number().gt(0).max(1),
});

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const ScheduleSchema = z.strictObject({
  /** UTC instant. */
  at: z.iso.datetime({ offset: true }),
  /** IANA timezone the time was chosen in (SPECS §7, OQ-6). */
  timezone: z.string().max(64).refine(isTimeZone, 'unknown IANA timezone'),
});

export const PostContentSchema = z.strictObject({
  /** Up to 20 so longer carousels can still be previewed; publishing enforces 10 (OQ-12). */
  mediaIds: z.array(z.uuid()).min(1).max(20),
  coverAssetId: z.uuid().nullable().optional(),
  coverFrameMs: z.number().int().min(0).nullable().optional(),
  caption: z.string().max(2200).nullable().optional(),
  hashtags: z.array(z.string().min(1).max(100)).max(30).optional(),
  location: z.string().max(200).nullable().optional(),
  schedule: ScheduleSchema.nullable().optional(),
  feedCrop: z
    .strictObject({ aspect: z.enum(['4:5', '1:1', '1.91:1', '3:4']), rects: z.record(z.uuid(), rect) })
    .nullable()
    .optional(),
  gridCrop: rect.nullable().optional(),
});
export type PostContent = z.infer<typeof PostContentSchema>;

export const UpdatePostSchema = PostContentSchema.extend({ revision: z.number().int().min(1) });
export type UpdatePost = z.infer<typeof UpdatePostSchema>;

export const PatchPostTextSchema = z.strictObject({
  revision: z.number().int().min(1),
  caption: z.string().max(2200).nullable().optional(),
  hashtags: z.array(z.string().min(1).max(100)).max(30).optional(),
  location: z.string().max(200).nullable().optional(),
});
export type PatchPostText = z.infer<typeof PatchPostTextSchema>;

export const RevisionSchema = z.strictObject({ revision: z.number().int().min(1) });

export const PublishNowSchema = z.strictObject({
  revision: z.number().int().min(1),
  /** The browser's IANA timezone, stored if the post had no date yet (SPECS §7). */
  timezone: z.string().max(64).refine(isTimeZone, 'unknown IANA timezone'),
});

export const GridSchema = z.strictObject({
  revision: z.number().int().min(1),
  pinnedPostIds: z.array(z.uuid()).max(3),
  archivedPostIds: z.array(z.uuid()).max(5000),
  unscheduledOrder: z.array(z.uuid()).max(5000),
  originalImportedOrder: z.array(z.uuid()).max(5000).nullable(),
  simulatedOrder: z.array(z.uuid()).max(5000).nullable().optional(),
});
export type GridInput = z.infer<typeof GridSchema>;

/** Reorder mode "Done" (SPECS §4): grid order and date swaps committed together. */
export const ReorderSchema = z.strictObject({
  revision: z.number().int().min(1),
  unscheduledOrder: z.array(z.uuid()).max(5000),
  simulatedOrder: z.array(z.uuid()).max(5000).nullable(),
  scheduleChanges: z
    .array(
      z.strictObject({
        postId: z.uuid(),
        revision: z.number().int().min(1),
        at: z.iso.datetime({ offset: true }),
        timezone: z.string().max(64).refine(isTimeZone, 'unknown IANA timezone'),
      }),
    )
    .max(500),
});
export type ReorderInput = z.infer<typeof ReorderSchema>;

export const HighlightsSchema = z.strictObject({
  items: z
    .array(z.strictObject({ id: z.uuid().optional(), title: z.string().min(1).max(30), coverAssetId: z.uuid().nullable() }))
    .max(100),
});
export type HighlightsInput = z.infer<typeof HighlightsSchema>;

export const ProfileFieldsSchema = z.strictObject({
  category: z.string().max(60).optional(),
  links: z
    .array(z.strictObject({ title: z.string().min(1).max(60), url: z.url({ protocol: /^https?$/ }) }))
    .max(5)
    .optional(),
});
export type ProfileFields = z.infer<typeof ProfileFieldsSchema>;
