const Database = require('better-sqlite3');
const { mkdirSync } = require('node:fs');
const { dirname } = require('node:path');

const migrations = [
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
  {
    version: 2,
    statements: [
      `CREATE TABLE IF NOT EXISTS epic_game_details (
        game_id INTEGER PRIMARY KEY,
        store_json TEXT,
        store_checked_at TEXT,
        download_size INTEGER,
        disk_size INTEGER,
        size_version TEXT,
        FOREIGN KEY (game_id) REFERENCES games(id)
      )`,
    ],
  },
  {
    version: 3,
    statements: [
      `CREATE TABLE IF NOT EXISTS epic_game_settings (
        game_id INTEGER PRIMARY KEY,
        wine_prefix TEXT NOT NULL,
        proton_path TEXT NOT NULL,
        FOREIGN KEY (game_id) REFERENCES games(id)
      )`,
    ],
  },
];

const gameSections = new Set([
  'all',
  'steam',
  'epic',
  'family',
  'free',
  'installed',
  'favorites',
]);

const installationFilters = new Set(['any', 'installed', 'not-installed']);

function listGames(database, input) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TypeError('Parâmetros inválidos');
  }

  const { section = 'all', search = '', installation = 'any' } = input;
  if (typeof section !== 'string' || !gameSections.has(section)) {
    throw new TypeError('Filtro de biblioteca inválido');
  }
  if (typeof search !== 'string' || search.length > 120) {
    throw new TypeError('Pesquisa inválida');
  }
  if (typeof installation !== 'string' || !installationFilters.has(installation)) {
    throw new TypeError('Filtro de instalação inválido');
  }

  const conditions = [];
  const parameters = [];

  if (section === 'steam') {
    conditions.push("LOWER(g.platform) = 'steam'");
  } else if (section === 'epic') {
    conditions.push("LOWER(g.platform) IN ('epic', 'epic games')");
  } else if (section === 'family' || section === 'free') {
    conditions.push(
      `EXISTS (
        SELECT 1
        FROM access_records ar
        WHERE ar.game_id = g.id AND ar.access_type = ?
      )`,
    );
    parameters.push(section === 'family' ? 'family_shared' : 'free_to_play');
  } else if (section === 'installed') {
    conditions.push('g.installed = 1');
  } else if (section === 'favorites') {
    conditions.push('g.favorite = 1');
  }

  if (installation !== 'any') {
    conditions.push(
      installation === 'installed' ? 'g.installed = 1' : 'COALESCE(g.installed, 0) = 0',
    );
  }

  if (search.trim()) {
    const escapedSearch = search.trim().replace(/[\\%_]/g, '\\$&');
    conditions.push("g.title LIKE ? ESCAPE '\\'");
    parameters.push(`%${escapedSearch}%`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return database
    .prepare(
      `SELECT g.id, g.platform, g.external_id, g.title, g.developer,
              g.description, g.cover_url, g.store_url, g.is_dlc, g.installed,
              g.install_path, g.playtime_minutes, g.favorite,
              GROUP_CONCAT(DISTINCT ar.access_type) AS access_types
       FROM games g
       LEFT JOIN access_records ar ON ar.game_id = g.id
       ${whereClause}
       GROUP BY g.id
       ORDER BY g.title COLLATE NOCASE
       LIMIT 250`,
    )
    .all(...parameters);
}

function migrateDatabase(database) {
  database.exec('BEGIN');
  try {
    database.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )`);

    for (const migration of migrations) {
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

function openDatabase(databasePath) {
  mkdirSync(dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);
  database.pragma('foreign_keys = ON');
  database.pragma('journal_mode = WAL');
  migrateDatabase(database);
  return database;
}

module.exports = {
  listGames,
  migrations,
  migrateDatabase,
  openDatabase,
};
