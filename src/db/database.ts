import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { DATABASE_NAME, MIGRATIONS, SCHEMA_VERSION } from './schema';

let opening: Promise<SQLiteDatabase> | null = null;

/** The app's single database connection (`feedplanner.db`, SPECS §18). */
export function getDatabase(): Promise<SQLiteDatabase> {
  if (!opening) {
    opening = (async () => {
      const db = await openDatabaseAsync(DATABASE_NAME);
      await migrate(db);
      return db;
    })();
    opening.catch(() => {
      opening = null;
    });
  }
  return opening;
}

/** Applies pending migrations in one transaction; user data is never dropped. */
export async function migrate(db: SQLiteDatabase): Promise<void> {
  // Connection settings must be applied outside the migration transaction.
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (!row) throw new Error('Could not read the database schema version');
  const current = row.user_version;
  if (current > SCHEMA_VERSION) {
    throw new Error(`Database schema ${current} is newer than this app supports (${SCHEMA_VERSION})`);
  }
  if (current === SCHEMA_VERSION) return;
  await db.withTransactionAsync(async () => {
    for (let v = current; v < SCHEMA_VERSION; v++) {
      await db.execAsync(MIGRATIONS[v]!);
    }
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}
