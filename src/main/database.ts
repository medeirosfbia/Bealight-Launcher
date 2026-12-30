import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Migration {
  version: number;
  statements: string[];
}

export const migrations: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS games (
        id INTEGER PRIMARY KEY,
        platform TEXT NOT NULL,
        external_id TEXT NOT NULL,
        title TEXT NOT NULL,
        developer TEXT,
        publisher TEXT,
        genre TEXT,
        description TEXT,
        cover_url TEXT,
        store_url TEXT,
        is_dlc INTEGER NOT NULL DEFAULT 0,
        installed INTEGER,
        install_path TEXT,
        playtime_minutes INTEGER,
        last_played_at TEXT,
        achievement_percent REAL,
        favorite INTEGER NOT NULL DEFAULT 0,
        last_seen_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (platform, external_id)
      )`,
      `CREATE TABLE IF NOT EXISTS access_records (
        id INTEGER PRIMARY KEY,
        game_id INTEGER NOT NULL,
        access_type TEXT NOT NULL,
        confidence TEXT NOT NULL,
        source TEXT NOT NULL,
        verified_at TEXT,
        FOREIGN KEY (game_id) REFERENCES games(id),
        UNIQUE (game_id, source)
      )`,
      `CREATE TABLE IF NOT EXISTS sync_runs (
        id INTEGER PRIMARY KEY,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        status TEXT NOT NULL,
        source TEXT,
        added_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        removed_count INTEGER NOT NULL DEFAULT 0,
        warning_count INTEGER NOT NULL DEFAULT 0,
        error_message TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS sync_events (
        id INTEGER PRIMARY KEY,
        sync_run_id INTEGER NOT NULL,
        game_id INTEGER,
        event_type TEXT NOT NULL,
        source TEXT NOT NULL,
        details_json TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (sync_run_id) REFERENCES sync_runs(id),
        FOREIGN KEY (game_id) REFERENCES games(id)
      )`,
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS launch_history (
        id INTEGER PRIMARY KEY,
        game_id INTEGER NOT NULL,
        launched_at TEXT NOT NULL,
        success INTEGER,
        error_message TEXT,
        FOREIGN KEY (game_id) REFERENCES games(id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_games_platform ON games(platform)`,
      `CREATE INDEX IF NOT EXISTS idx_games_title ON games(title)`,
      `CREATE INDEX IF NOT EXISTS idx_access_type ON access_records(access_type)`,
    ],
  },
];

export function openDatabase(databasePath: string): Database.Database {
  mkdirSync(dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);
  database.pragma('foreign_keys = ON');
  database.pragma('journal_mode = WAL');

  migrateDatabase(database);
  return database;
}

export function migrateDatabase(database: Database.Database): void {
  database.exec('BEGIN');
  try {
    for (const migration of migrations) {
      const exists = database
        .prepare('SELECT 1 FROM sqlite_master WHERE type = ? AND name = ?')
        .get('table', 'schema_migrations');

      if (!exists) {
        database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          applied_at TEXT NOT NULL
        )`);
      }

      const applied = database
        .prepare('SELECT 1 FROM schema_migrations WHERE version = ?')
        .get(migration.version);

      if (applied) {
        continue;
      }

      for (const statement of migration.statements) {
        database.exec(statement);
      }

      database
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
        .run(migration.version, new Date().toISOString());
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}
