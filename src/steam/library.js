const { getOwnedGames, getStoreItems } = require('./api');
const { findLocalAccount, readInstalledGames, readLocalPlaytime } = require('./local');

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
      installPath: installed.get(externalId)?.installPath ?? null,
      playtime: Number.isSafeInteger(game.playtime_forever) ? game.playtime_forever : null,
      lastPlayedAt: toIsoDate(game.rtime_last_played),
      accessType: game.free ? 'free_to_play' : 'owned',
    };
  });
}

function upsertSteamGames(database, games, source = 'steam-api') {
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
     VALUES (?, ?, 'confirmed', ?, ?)
     ON CONFLICT (game_id, source) DO UPDATE SET
       access_type = excluded.access_type,
       verified_at = excluded.verified_at`,
  );
  // A conta conectada é a fonte mais segura e substitui o que foi deduzido dos arquivos.
  const removeLocalAccess = database.prepare(
    `DELETE FROM access_records WHERE game_id = ? AND source = 'steam-local'`,
  );
  let added = 0;
  for (const { accessType, ...game } of games) {
    if (!findGame.get(game.externalId)) {
      added += 1;
    }
    upsertGame.run({ ...game, now });
    const { id } = findGame.get(game.externalId);
    if (source === 'steam-api') {
      removeLocalAccess.run(id);
    }
    upsertAccess.run(id, accessType, source, now);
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

// Itens instalados que não são jogos, como o Proton. Guardados para não consultar a loja
// de novo a cada vez que a janela volta a ficar ativa.
const knownTools = new Set();

// Jogos instalados que a conta conectada não trouxe, como os da família.
async function findUnlistedGames(home, listed, installed, fetchImpl) {
  const missing = [...installed.keys()].filter((id) => !listed.has(id) && !knownTools.has(id));
  if (missing.length === 0) {
    return [];
  }
  const [store, account] = await Promise.all([
    getStoreItems(missing.map(Number), fetchImpl),
    findLocalAccount(home),
  ]);
  const games = missing.filter((id) => store.items.get(Number(id))?.isGame);
  if (!store.failed) {
    missing.filter((id) => !games.includes(id)).forEach((id) => knownTools.add(id));
  }
  return games.map((id) => ({
    ...mapSteamLibrary([{ appid: Number(id) }], store.items, installed)[0],
    accessType:
      account && installed.get(id).owner !== account.steamId ? 'family_shared' : 'owned',
  }));
}

// Quem instala e remove é a Steam, fora do app. Relê os arquivos dela e diz se algo mudou.
async function refreshSteamInstalls(database, home, fetchImpl) {
  const installed = await readInstalledGames(home);
  const games = database
    .prepare(`SELECT id, external_id, installed, install_path FROM games WHERE platform = 'steam'`)
    .all();
  const pathOf = (game) => installed.get(game.external_id)?.installPath ?? null;
  const changed = games.filter(
    (game) =>
      (installed.has(game.external_id) ? 1 : 0) !== (game.installed ?? 0) ||
      pathOf(game) !== game.install_path,
  );
  const unlisted = await findUnlistedGames(
    home,
    new Set(games.map((game) => game.external_id)),
    installed,
    fetchImpl,
  );
  const update = database.prepare(
    'UPDATE games SET installed = ?, install_path = ?, updated_at = ? WHERE id = ?',
  );
  const now = new Date().toISOString();
  database.transaction(() => {
    for (const game of changed) {
      update.run(installed.has(game.external_id) ? 1 : 0, pathOf(game), now, game.id);
    }
    upsertSteamGames(database, unlisted, 'steam-local');
  })();
  return changed.length > 0 || unlisted.length > 0;
}

// Completa o que a API não informa. Um valor daqui nunca diminui o que já se sabe.
async function refreshSteamPlaytime(database, home, steamId) {
  const account = steamId ?? (await findLocalAccount(home))?.steamId;
  const playtime = await readLocalPlaytime(home, account);
  const update = database.prepare(
    `UPDATE games SET
       playtime_minutes = MAX(COALESCE(playtime_minutes, 0), @minutes),
       last_played_at = MAX(COALESCE(last_played_at, ''), @lastPlayedAt)
     WHERE platform = 'steam' AND external_id = @appId
       AND (playtime_minutes IS NULL OR playtime_minutes < @minutes
         OR COALESCE(last_played_at, '') < @lastPlayedAt)`,
  );
  let changes = 0;
  database.transaction(() => {
    for (const [appId, times] of playtime) {
      changes += update.run({ appId, ...times }).changes;
    }
  })();
  return changes > 0;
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
  refreshSteamPlaytime,
  syncSteamLibrary,
};
