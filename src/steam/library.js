const { getOwnedGames, getStoreItems } = require('./api');
const { readInstalledGames } = require('./local');

function toIsoDate(seconds) {
  return Number.isSafeInteger(seconds) && seconds > 0
    ? new Date(seconds * 1000).toISOString()
    : null;
}

function mapSteamLibrary(ownedGames, storeItems, installed) {
  return ownedGames.flatMap((game) => {
    const store = storeItems.get(game.appid);
    if (store?.isSoftware) {
      return [];
    }
    const externalId = String(game.appid);
    return {
      externalId,
      title: store?.title ?? game.name ?? externalId,
      developer: store?.developer ?? null,
      description: store?.description ?? null,
      coverUrl: store?.coverUrl ?? null,
      portraitUrl: store?.portraitUrl ?? null,
      installed: installed.has(externalId) ? 1 : 0,
      installPath: installed.get(externalId) ?? null,
      playtime: Number.isSafeInteger(game.playtime_forever) ? game.playtime_forever : null,
      lastPlayedAt: toIsoDate(game.rtime_last_played),
      accessType: game.free ? 'free_to_play' : 'owned',
    };
  });
}

function upsertSteamGames(database, games) {
  const now = new Date().toISOString();
  const findGame = database.prepare(
    `SELECT id FROM games WHERE platform = 'steam' AND external_id = ?`,
  );
  const upsertGame = database.prepare(
    `INSERT INTO games (
      platform, external_id, title, developer, description, cover_url, portrait_url,
      installed, install_path, playtime_minutes, last_played_at, last_seen_at, created_at, updated_at
    ) VALUES (
      'steam', @externalId, @title, @developer, @description, @coverUrl, @portraitUrl,
      @installed, @installPath, @playtime, @lastPlayedAt, @now, @now, @now
    )
    ON CONFLICT (platform, external_id) DO UPDATE SET
      title = excluded.title,
      developer = COALESCE(excluded.developer, games.developer),
      description = COALESCE(excluded.description, games.description),
      cover_url = COALESCE(excluded.cover_url, games.cover_url),
      portrait_url = COALESCE(excluded.portrait_url, games.portrait_url),
      installed = excluded.installed,
      install_path = excluded.install_path,
      playtime_minutes = COALESCE(excluded.playtime_minutes, games.playtime_minutes),
      last_played_at = COALESCE(excluded.last_played_at, games.last_played_at),
      last_seen_at = excluded.last_seen_at,
      updated_at = excluded.updated_at`,
  );
  const upsertAccess = database.prepare(
    `INSERT INTO access_records (game_id, access_type, confidence, source, verified_at)
     VALUES (?, ?, 'confirmed', 'steam-api', ?)
     ON CONFLICT (game_id, source) DO UPDATE SET
       access_type = excluded.access_type,
       verified_at = excluded.verified_at`,
  );
  let added = 0;
  for (const { accessType, ...game } of games) {
    if (!findGame.get(game.externalId)) {
      added += 1;
    }
    upsertGame.run({ ...game, now });
    upsertAccess.run(findGame.get(game.externalId).id, accessType, now);
  }
  return { added, updated: games.length - added };
}

async function syncSteamLibrary(database, account, home, fetchImpl) {
  const run = database
    .prepare(`INSERT INTO sync_runs (started_at, status, source) VALUES (?, 'running', 'steam')`)
    .run(new Date().toISOString()).lastInsertRowid;
  try {
    const owned = await getOwnedGames(account, fetchImpl);
    const [store, installed] = await Promise.all([
      getStoreItems(owned.map((game) => game.appid), fetchImpl),
      readInstalledGames(home),
    ]);
    const games = mapSteamLibrary(owned, store.items, installed);
    const counts = database.transaction(() => {
      const result = upsertSteamGames(database, games);
      database
        .prepare(
          `UPDATE sync_runs SET finished_at = ?, status = 'completed',
             added_count = ?, updated_count = ? WHERE id = ?`,
        )
        .run(new Date().toISOString(), result.added, result.updated, run);
      return result;
    })();
    return {
      ...counts,
      total: games.length,
      warning: store.failed ? 'Algumas capas não puderam ser carregadas agora.' : null,
    };
  } catch (error) {
    database
      .prepare(
        `UPDATE sync_runs SET finished_at = ?, status = 'failed', error_message = ? WHERE id = ?`,
      )
      .run(new Date().toISOString(), String(error.message).slice(0, 2000), run);
    throw error;
  }
}

// Quem instala e remove é a Steam, fora do app. Relê os arquivos dela e diz se algo mudou.
async function refreshSteamInstalls(database, home) {
  const games = database
    .prepare(`SELECT id, external_id, installed, install_path FROM games WHERE platform = 'steam'`)
    .all();
  if (games.length === 0) {
    return false;
  }
  const installed = await readInstalledGames(home);
  const changed = games.filter(
    (game) =>
      (installed.has(game.external_id) ? 1 : 0) !== (game.installed ?? 0) ||
      (installed.get(game.external_id) ?? null) !== game.install_path,
  );
  const update = database.prepare(
    'UPDATE games SET installed = ?, install_path = ?, updated_at = ? WHERE id = ?',
  );
  const now = new Date().toISOString();
  database.transaction(() => {
    for (const { id, external_id: appId } of changed) {
      update.run(installed.has(appId) ? 1 : 0, installed.get(appId) ?? null, now, id);
    }
  })();
  return changed.length > 0;
}

// Só ações conhecidas e um número de jogo viram endereço para o cliente da Steam.
function getSteamActionUrl(action, appId) {
  const commands = new Map([
    ['play', 'rungameid'],
    ['install', 'install'],
    ['uninstall', 'uninstall'],
  ]);
  if (!commands.has(action) || !/^[1-9]\d{0,9}$/.test(appId)) {
    throw new TypeError('Ação da Steam inválida.');
  }
  return `steam://${commands.get(action)}/${appId}`;
}

module.exports = {
  getSteamActionUrl,
  mapSteamLibrary,
  refreshSteamInstalls,
  syncSteamLibrary,
};
