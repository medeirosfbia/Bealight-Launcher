const Database = require('better-sqlite3');
const { mkdirSync } = require('node:fs');
const { dirname } = require('node:path');
const { CATEGORIES, addLabels } = require('./categories');
const { groupGames } = require('./game-groups');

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
  {
    version: 4,
    statements: ['ALTER TABLE games ADD COLUMN portrait_url TEXT'],
  },
  {
    // Outro programa que instalou o jogo, como 'heroic'. Vazio quando foi este app ou a loja.
    version: 5,
    statements: ['ALTER TABLE games ADD COLUMN installed_by TEXT'],
  },
  {
    // Jogos que a pessoa não quer ver em "O que jogar".
    version: 6,
    statements: ['ALTER TABLE games ADD COLUMN skip_suggestion INTEGER NOT NULL DEFAULT 0'],
  },
  {
    // Etiquetas da Steam, de onde saem as categorias, e as coleções que a pessoa cria.
    version: 7,
    statements: [
      `CREATE TABLE IF NOT EXISTS game_catalog (
        game_id INTEGER PRIMARY KEY,
        steam_app_id INTEGER,
        tags_json TEXT NOT NULL,
        players_json TEXT NOT NULL,
        checked_at TEXT NOT NULL,
        FOREIGN KEY (game_id) REFERENCES games(id)
      )`,
      `CREATE TABLE IF NOT EXISTS collections (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS collection_games (
        collection_id INTEGER NOT NULL,
        game_id INTEGER NOT NULL,
        PRIMARY KEY (collection_id, game_id),
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE,
        FOREIGN KEY (game_id) REFERENCES games(id)
      )`,
    ],
  },
  {
    // Onde a pessoa parou no jogo, nas palavras dela.
    version: 8,
    statements: [
      'ALTER TABLE games ADD COLUMN note TEXT',
      'ALTER TABLE games ADD COLUMN noted_at TEXT',
    ],
  },
  {
    // Como estavam os saves na última sincronização com a nuvem da Epic.
    version: 9,
    statements: [
      `CREATE TABLE IF NOT EXISTS epic_saves (
        game_id INTEGER PRIMARY KEY,
        auto INTEGER NOT NULL DEFAULT 1,
        save_path TEXT,
        fingerprint TEXT,
        remote_date TEXT,
        synced_at TEXT,
        error TEXT,
        FOREIGN KEY (game_id) REFERENCES games(id)
      )`,
    ],
  },
];

const gameSections = new Set([
  'all',
  'games',
  'dlc',
  'steam',
  'epic',
  'family',
  'free',
  'installed',
  'favorites',
]);

const storeFilters = new Set(['any', 'steam', 'epic', 'external']);

// Um jogo de fora das lojas só existe na biblioteca enquanto está instalado.
const LISTED = "NOT (g.platform = 'external' AND COALESCE(g.installed, 0) = 0)";
const installationFilters = new Set(['any', 'installed', 'not-installed']);

const GAME_COLUMNS = `g.id, g.platform, g.external_id, g.title, g.developer,
  g.description, g.cover_url, g.portrait_url, g.store_url, g.is_dlc, g.installed,
  g.install_path, g.installed_by, g.playtime_minutes, g.last_played_at, g.favorite,
  g.skip_suggestion, g.note, g.noted_at,
  (SELECT MAX(lh.launched_at) FROM launch_history lh
   WHERE lh.game_id = g.id AND lh.success = 1) AS last_launched_at`;

function queryGames(database, conditions, parameters = []) {
  return database
    .prepare(
      `SELECT ${GAME_COLUMNS}, GROUP_CONCAT(DISTINCT ar.access_type) AS access_types
       FROM games g
       LEFT JOIN access_records ar ON ar.game_id = g.id
       WHERE ${conditions.join(' AND ')}
       GROUP BY g.id
       ORDER BY g.title COLLATE NOCASE, g.id
       LIMIT 5000`,
    )
    .all(...parameters);
}

// Cada grupo reúne as cópias de um jogo, com a melhor para jogar na frente.
function getGameGroups(database) {
  return groupGames(queryGames(database, [LISTED, 'g.is_dlc = 0'])).map((copies) =>
    copies.sort(
      (first, second) =>
        (second.installed ?? 0) - (first.installed ?? 0) ||
        (second.last_played_at ?? '').localeCompare(first.last_played_at ?? '') ||
        first.id - second.id,
    ),
  );
}

// Estas marcas são do jogo, então valem para todas as cópias.
function withCopies(game, copies) {
  // Se as cópias tiverem notas diferentes, vale a mais recente.
  const [noted] = copies
    .filter((copy) => copy.note)
    .sort((first, second) => second.noted_at.localeCompare(first.noted_at));
  const marks = {
    note: noted?.note ?? null,
    noted_at: noted?.noted_at ?? null,
    favorite: copies.some((copy) => copy.favorite === 1) ? 1 : 0,
    skip_suggestion: copies.some((copy) => copy.skip_suggestion === 1) ? 1 : 0,
  };
  return { ...game, ...marks, copies: copies.map((copy) => ({ ...copy, ...marks })) };
}

function listGames(database, input) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TypeError('Parâmetros inválidos');
  }

  const { section = 'all', store = 'any', search = '', installation = 'any' } = input;
  const { category = null, collection = null } = input;
  if (typeof section !== 'string' || !gameSections.has(section)) {
    throw new TypeError('Filtro de biblioteca inválido');
  }
  if (typeof store !== 'string' || !storeFilters.has(store)) {
    throw new TypeError('Filtro de loja inválido');
  }
  if (typeof search !== 'string' || search.length > 120) {
    throw new TypeError('Pesquisa inválida');
  }
  if (typeof installation !== 'string' || !installationFilters.has(installation)) {
    throw new TypeError('Filtro de instalação inválido');
  }
  if (category !== null && !CATEGORIES.some(({ id }) => id === category)) {
    throw new TypeError('Categoria inválida');
  }
  if (collection !== null && !Number.isSafeInteger(collection)) {
    throw new TypeError('Coleção inválida');
  }

  const conditions = [LISTED];
  const parameters = [];

  if (section === 'steam') {
    conditions.push("LOWER(g.platform) = 'steam'");
  } else if (section === 'epic') {
    conditions.push("LOWER(g.platform) IN ('epic', 'epic games')");
  } else if (section === 'games' || section === 'dlc') {
    conditions.push(section === 'dlc' ? 'g.is_dlc = 1' : 'g.is_dlc = 0');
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

  if (store !== 'any') {
    conditions.push('LOWER(g.platform) = ?');
    parameters.push(store);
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

  const matches = new Map(
    queryGames(database, conditions, parameters).map((game) => [game.id, game]),
  );
  const games = [...matches.values()]
    .filter((game) => game.is_dlc)
    .map((game) => withCopies(game, [game]));
  for (const copies of getGameGroups(database)) {
    const found = copies.find((copy) => matches.has(copy.id));
    // Sem escolher uma loja, vale o jogo como um todo: aparece a melhor cópia, e basta uma
    // instalada para ele contar como instalado.
    const game = found && store === 'any' ? copies[0] : found;
    if (game && !(installation === 'not-installed' && game.installed === 1)) {
      games.push(withCopies(game, copies));
    }
  }
  return addLabels(database, games)
    .filter(
      (game) =>
        (category === null || game.categories.includes(category)) &&
        (collection === null || game.collections.includes(collection)),
    )
    .sort((first, second) => first.title.localeCompare(second.title, 'pt-BR'));
}

// Números mostrados na biblioteca. Conteúdos adicionais não contam como jogos.
function getLibraryStatus(database, featured = 'installed') {
  const groups = getGameGroups(database);
  const count = (condition) =>
    database.prepare(`SELECT COUNT(*) AS count FROM games g WHERE ${LISTED} AND ${condition}`).get().count;
  const withAccess = (type) =>
    count(
      `EXISTS (SELECT 1 FROM access_records ar
               WHERE ar.game_id = g.id AND ar.access_type = '${type}')`,
    );
  const lastSync = database.prepare(
    `SELECT started_at, status FROM sync_runs WHERE source = ? ORDER BY id DESC LIMIT 1`,
  );
  const stores = ['epic', 'steam', 'external'].map((id) => ({
    id,
    total: count(`g.is_dlc = 0 AND LOWER(g.platform) = '${id}'`),
    installed: count(`g.is_dlc = 0 AND g.installed = 1 AND LOWER(g.platform) = '${id}'`),
    lastSync: lastSync.get(id) ?? null,
  }));
  return {
    total: groups.length,
    installed: groups.filter((copies) => copies[0].installed === 1).length,
    featured: listFeaturedGames(database, featured, groups),
    stores,
    collections: {
      favorites:
        groups.filter((copies) => copies.some((copy) => copy.favorite === 1)).length +
        count('g.is_dlc = 1 AND g.favorite = 1'),
      dlc: count('g.is_dlc = 1'),
      family: withAccess('family_shared'),
      free: withAccess('free_to_play'),
    },
  };
}

// Jogos da faixa de destaque, sempre com os jogados por último na frente.
const featuredConditions = {
  recent: 'last_launched_at IS NOT NULL',
  installed: 'installed = 1',
  favorites: 'favorite = 1',
};

function listFeaturedGames(database, featured, groups) {
  if (featured === 'off') {
    return [];
  }
  if (!Object.hasOwn(featuredConditions, featured)) {
    throw new TypeError('Destaque da biblioteca inválido.');
  }
  const rows = database
    .prepare(
      `SELECT * FROM (
         SELECT g.id, g.title, g.installed, g.favorite,
                NULLIF(MAX(
                  COALESCE((SELECT MAX(lh.launched_at) FROM launch_history lh
                            WHERE lh.game_id = g.id), ''),
                  COALESCE(g.last_played_at, '')
                ), '') AS last_launched_at
         FROM games g
         WHERE g.is_dlc = 0 AND ${LISTED}
       )
       WHERE ${featuredConditions[featured]}
       ORDER BY last_launched_at IS NULL, last_launched_at DESC, title COLLATE NOCASE`,
    )
    .all();
  const groupOf = new Map(groups.flatMap((copies) => copies.map((copy) => [copy.id, copies])));
  const highlights = new Map();
  for (const { id, last_launched_at } of rows) {
    const copies = groupOf.get(id);
    if (!highlights.has(copies)) {
      // Entre cópias instaladas vale a jogada por último; sem nenhuma, a que apareceu.
      const played = copies.find((copy) => copy.id === id);
      const game = played.installed === 1 || copies[0].installed !== 1 ? played : copies[0];
      highlights.set(copies, { ...withCopies(game, copies), last_launched_at });
    }
  }
  return addLabels(database, [...highlights.values()].slice(0, 6));
}

function updateCopies(database, gameId, assignments, values) {
  if (!Number.isSafeInteger(gameId)) {
    throw new TypeError('Jogo inválido.');
  }
  const copies = getGameGroups(database).find((group) =>
    group.some((copy) => copy.id === gameId),
  ) ?? [{ id: gameId }];
  const update = database.prepare(`UPDATE games SET ${assignments} WHERE id = ?`);
  database.transaction(() => {
    for (const { id } of copies) {
      update.run(...values, id);
    }
  })();
}

function setMark(database, column, gameId, marked) {
  if (typeof marked !== 'boolean') {
    throw new TypeError('Jogo inválido.');
  }
  updateCopies(database, gameId, `${column} = ?`, [marked ? 1 : 0]);
}

function setFavorite(database, gameId, favorite) {
  setMark(database, 'favorite', gameId, favorite);
}

function setSkipSuggestion(database, gameId, skip) {
  setMark(database, 'skip_suggestion', gameId, skip);
}

// Um texto vazio apaga a nota. Devolve o que ficou guardado.
function setNote(database, gameId, text) {
  if (typeof text !== 'string' || text.length > 2000) {
    throw new TypeError('Nota inválida.');
  }
  const note = text.trim() || null;
  const noted_at = note && new Date().toISOString();
  updateCopies(database, gameId, 'note = ?, noted_at = ?', [note, noted_at]);
  return { note, noted_at };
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
  getLibraryStatus,
  listGames,
  migrations,
  migrateDatabase,
  openDatabase,
  setFavorite,
  setNote,
  setSkipSuggestion,
};
