/**
 * SQLite schema (SPECS §10). Each entry migrates from version i to i+1; the database's
 * `PRAGMA user_version` holds the number of applied migrations. Never edit a shipped
 * migration: append a new one. Table and file names stay brand-neutral (SPECS §18).
 */
export const DATABASE_NAME = 'feedplanner.db';

export const MIGRATIONS: string[] = [
  // 1: profile, media, posts, grid variant, highlights (step 3)
  `
  CREATE TABLE profiles (
    id TEXT PRIMARY KEY NOT NULL,
    instagram_account_id TEXT,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE media_assets (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    ref TEXT NOT NULL,
    poster_ref TEXT,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    duration_sec REAL,
    file_size_bytes INTEGER,
    mime_type TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE posts (
    id TEXT PRIMARY KEY NOT NULL,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    origin TEXT NOT NULL CHECK (origin IN ('planned', 'imported')),
    status TEXT NOT NULL CHECK (status IN ('draft', 'scheduled', 'published_pending_match', 'published', 'removed')),
    kind TEXT NOT NULL CHECK (kind IN ('photo', 'carousel', 'reel')),
    media_ids TEXT NOT NULL,
    cover_asset_id TEXT,
    cover_frame_ms INTEGER,
    caption TEXT,
    hashtags TEXT,
    location TEXT,
    scheduled_at TEXT,
    timezone TEXT,
    published_at TEXT,
    remote_id TEXT,
    is_shared_to_feed INTEGER,
    feed_crop TEXT,
    grid_crop TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX posts_profile_status ON posts (profile_id, status);
  CREATE INDEX posts_scheduled_at ON posts (scheduled_at);

  CREATE TABLE grid_variants (
    id TEXT PRIMARY KEY NOT NULL,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    pinned_post_ids TEXT NOT NULL,
    archived_post_ids TEXT NOT NULL,
    unscheduled_order TEXT NOT NULL,
    original_imported_order TEXT
  );

  CREATE TABLE highlights (
    id TEXT PRIMARY KEY NOT NULL,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    cover_asset_id TEXT,
    sort_order INTEGER NOT NULL,
    remote_id TEXT
  );

  CREATE TABLE app_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
];

export const SCHEMA_VERSION = MIGRATIONS.length;
