const { readFile } = require('node:fs/promises');
const path = require('node:path');

function parseGameList(serialized, description) {
  let games;
  try {
    games = JSON.parse(serialized);
  } catch {
    throw new Error(`O Legendary retornou uma resposta inválida para ${description}.`);
  }
  if (!Array.isArray(games)) {
    throw new Error(`A resposta do Legendary para ${description} não é uma lista.`);
  }
  return games;
}

function getText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

const WIDE_IMAGES = ['OfferImageWide', 'DieselStoreFrontWide', 'DieselGameBox'];
const TALL_IMAGES = ['OfferImageTall', 'DieselGameBoxTall'];

function findImage(metadata, types) {
  const images = Array.isArray(metadata?.keyImages) ? metadata.keyImages : [];
  for (const type of types) {
    const image = images.find(
      (candidate) => candidate?.type === type && typeof candidate.url === 'string',
    );
    if (image) {
      return image.url;
    }
  }
  return null;
}

function imageUrl(metadata) {
  return (
    findImage(metadata, [...WIDE_IMAGES, ...TALL_IMAGES]) ??
    (Array.isArray(metadata?.keyImages)
      ? metadata.keyImages.find((image) => typeof image?.url === 'string')?.url
      : null) ??
    null
  );
}

// As capas verticais já estão nos metadados guardados. Preenchê-las aqui evita exigir
// uma nova sincronização de quem já tinha a biblioteca carregada.
async function fillPortraitCovers(database, cacheDirectory) {
  const games = database
    .prepare(
      `SELECT id, external_id FROM games WHERE platform = 'epic' AND portrait_url IS NULL`,
    )
    .all();
  const update = database.prepare('UPDATE games SET portrait_url = ? WHERE id = ?');
  const found = await Promise.all(
    games.map(async ({ id, external_id: appName }) => {
      if (path.basename(appName) !== appName) {
        return null;
      }
      try {
        const file = path.join(cacheDirectory, 'metadata', `${appName}.json`);
        const url = findImage(JSON.parse(await readFile(file, 'utf8')).metadata, TALL_IMAGES);
        return url && { id, url };
      } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) {
          return null;
        }
        throw error;
      }
    }),
  );
  database.transaction(() => {
    for (const cover of found.filter(Boolean)) {
      update.run(cover.url, cover.id);
    }
  })();
}

function mapEpicLibrary(availableGames, installedGames) {
  const installedByAppName = new Map(
    installedGames
      .filter((game) => getText(game.app_name))
      .map((game) => [game.app_name, game]),
  );
  const mapped = new Map();

  for (const game of availableGames) {
    const items = [
      { item: game, isDlc: Boolean(game.metadata?.mainGameItem) },
      ...(Array.isArray(game.dlcs)
        ? game.dlcs.map((dlc) => ({ item: dlc, isDlc: true }))
        : []),
    ];

    for (const { item, isDlc } of items) {
      const externalId = getText(item.app_name);
      if (!externalId) {
        continue;
      }

      const metadata = item.metadata ?? {};
      const installed = installedByAppName.get(externalId);
      mapped.set(externalId, {
        externalId,
        title: getText(item.app_title) ?? externalId,
        developer: getText(metadata.developer),
        coverUrl: imageUrl(metadata),
        portraitUrl: findImage(metadata, TALL_IMAGES),
        description: getText(metadata.description),
        isDlc,
        installed: installed ? 1 : 0,
        installPath: getText(installed?.install_path),
      });
    }
  }
  return [...mapped.values()];
}

function upsertEpicGames(database, games) {
  const now = new Date().toISOString();
  const findGame = database.prepare(
    'SELECT id FROM games WHERE platform = ? AND external_id = ?',
  );
  const upsertGame = database.prepare(
    `INSERT INTO games (
      platform, external_id, title, developer, description, cover_url, portrait_url, is_dlc,
      installed, install_path, last_seen_at, created_at, updated_at
    ) VALUES ('epic', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (platform, external_id) DO UPDATE SET
      title = excluded.title,
      developer = COALESCE(excluded.developer, games.developer),
      description = COALESCE(excluded.description, games.description),
      cover_url = COALESCE(excluded.cover_url, games.cover_url),
      portrait_url = COALESCE(excluded.portrait_url, games.portrait_url),
      is_dlc = excluded.is_dlc,
      installed = excluded.installed,
      install_path = excluded.install_path,
      installed_by = NULL,
      last_seen_at = excluded.last_seen_at,
      updated_at = excluded.updated_at`,
  );
  const upsertAccess = database.prepare(
    `INSERT INTO access_records (
      game_id, access_type, confidence, source, verified_at
    ) VALUES (?, 'owned', 'confirmed', 'legendary', ?)
    ON CONFLICT (game_id, source) DO UPDATE SET
      access_type = excluded.access_type,
      confidence = excluded.confidence,
      verified_at = excluded.verified_at`,
  );

  let added = 0;
  let updated = 0;
  for (const game of games) {
    const existing = findGame.get('epic', game.externalId);
    upsertGame.run(
      game.externalId,
      game.title,
      game.developer,
      game.description,
      game.coverUrl,
      game.portraitUrl,
      game.isDlc ? 1 : 0,
      game.installed,
      game.installPath,
      now,
      now,
      now,
    );
    const saved = findGame.get('epic', game.externalId);
    upsertAccess.run(saved.id, now);
    if (existing) {
      updated += 1;
    } else {
      added += 1;
    }
  }
  return { added, updated };
}

async function syncEpicLibrary(database, legendarySession) {
  const startedAt = new Date().toISOString();
  const syncRun = database
    .prepare(
      `INSERT INTO sync_runs (started_at, status, source)
       VALUES (?, 'running', 'epic')`,
    )
    .run(startedAt);

  try {
    const [availableOutput, installedOutput] = await legendarySession.runCommands([
      ['list', '--json'],
      ['list-installed', '--json'],
    ]);
    const available = parseGameList(availableOutput, 'a biblioteca Epic');
    const installed = parseGameList(installedOutput, 'os jogos instalados');
    const games = mapEpicLibrary(available, installed);

    const upsertResult = database.transaction(() => {
      const counts = upsertEpicGames(database, games);
      database
        .prepare(
          `UPDATE sync_runs
           SET finished_at = ?, status = 'completed',
               added_count = ?, updated_count = ?
           WHERE id = ?`,
        )
        .run(new Date().toISOString(), counts.added, counts.updated, syncRun.lastInsertRowid);
      return counts;
    })();

    return { ...upsertResult, total: games.length };
  } catch (error) {
    database
      .prepare(
        `UPDATE sync_runs
         SET finished_at = ?, status = 'failed', error_message = ?
         WHERE id = ?`,
      )
      .run(
        new Date().toISOString(),
        String(error.message).slice(0, 2000),
        syncRun.lastInsertRowid,
      );
    throw error;
  }
}

module.exports = {
  fillPortraitCovers,
  mapEpicLibrary,
  syncEpicLibrary,
};
