const { getBaseTitle, normalizeTitle } = require('./game-groups');
const { getStoreTags, searchStore } = require('./steam/api');

const RETRY_DAYS = 30;
const BATCH = 30;
const PARALLEL_SEARCHES = 3;

// Para classificar, uma edição ou versão de teste vale pelo jogo original.
function getLooseTitle(title) {
  return getBaseTitle(normalizeTitle(title)).replace(
    / (?:\w+ edition|remastered|redux|(?:tech )?beta|public testing)$/,
    '',
  );
}

// Procura o jogo no catálogo da Steam pelo nome. Um nome apenas parecido não serve.
async function findSteamApp(title, fetchImpl) {
  const loose = getLooseTitle(title);
  for (const term of new Set([title.replace(/[™®©]/g, '').trim(), loose])) {
    const results = term ? await searchStore(term, fetchImpl) : [];
    const match =
      results.find((item) => normalizeTitle(item.name) === normalizeTitle(title)) ??
      results.find((item) => getLooseTitle(item.name) === loose);
    if (match) {
      return match.id;
    }
  }
  return null;
}

function listPending(database) {
  const retryBefore = new Date(Date.now() - RETRY_DAYS * 24 * 60 * 60 * 1000).toISOString();
  return database
    .prepare(
      `SELECT g.id, g.platform, g.external_id, g.title
       FROM games g
       LEFT JOIN game_catalog c ON c.game_id = g.id
       WHERE g.is_dlc = 0 AND NOT (g.platform = 'external' AND COALESCE(g.installed, 0) = 0)
         AND (c.game_id IS NULL OR (c.tags_json = '[]' AND c.checked_at < ?))
       ORDER BY g.id`,
    )
    .all(retryBefore);
}

async function findApps(games, fetchImpl) {
  const apps = new Map();
  const queue = [...games];
  await Promise.all(
    Array.from({ length: PARALLEL_SEARCHES }, async () => {
      for (let game = queue.shift(); game; game = queue.shift()) {
        apps.set(
          game.id,
          game.platform === 'steam'
            ? Number(game.external_id)
            : await findSteamApp(game.title, fetchImpl),
        );
      }
    }),
  );
  return apps;
}

// Busca as etiquetas dos jogos que ainda não têm e diz se algo mudou. O que já foi
// encontrado fica guardado mesmo que a conexão falhe no meio.
async function updateCatalog(
  database,
  { fetchImpl, isClosed = () => false, onStart = () => {} } = {},
) {
  const pending = listPending(database);
  if (pending.length > 0) {
    onStart();
  }
  const save = database.prepare(
    `INSERT INTO game_catalog (game_id, steam_app_id, tags_json, players_json, checked_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (game_id) DO UPDATE SET
       steam_app_id = excluded.steam_app_id, tags_json = excluded.tags_json,
       players_json = excluded.players_json, checked_at = excluded.checked_at`,
  );
  for (let start = 0; start < pending.length; start += BATCH) {
    const games = pending.slice(start, start + BATCH);
    const apps = await findApps(games, fetchImpl);
    const appIds = [...new Set([...apps.values()].filter(Boolean))];
    const found = appIds.length > 0 ? await getStoreTags(appIds, fetchImpl) : new Map();
    if (isClosed()) {
      return false;
    }
    const now = new Date().toISOString();
    database.transaction(() => {
      for (const { id } of games) {
        const appId = apps.get(id);
        const { tags = [], players = [] } = found.get(appId) ?? {};
        save.run(id, appId, JSON.stringify(tags), JSON.stringify(players), now);
      }
    })();
  }
  return pending.length > 0;
}

module.exports = { updateCatalog };
