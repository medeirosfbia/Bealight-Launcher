const { readFile } = require('node:fs/promises');
const path = require('node:path');

const STORE_CONTENT_URL = 'https://store-content.ak.epicgames.com/api';
const STORE_CACHE_MS = 7 * 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10000;

function getText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

// Os textos da loja misturam HTML e Markdown; a interface mostra texto simples.
function toPlainText(value) {
  const text = getText(value);
  if (!text) {
    return null;
  }
  return getText(
    text
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\*\*|__/g, '')
      .replace(/^[*-]\s+/gm, '• ')
      .replace(/\n{3,}/g, '\n\n'),
  );
}

async function readLocalDetails(cacheDirectory, appName) {
  if (path.basename(appName) !== appName) {
    throw new Error('O identificador deste jogo Epic é inválido.');
  }
  let game;
  try {
    game = JSON.parse(
      await readFile(path.join(cacheDirectory, 'metadata', `${appName}.json`), 'utf8'),
    );
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }

  const metadata = game.metadata ?? {};
  const attributes = metadata.customAttributes ?? {};
  const title = getText(game.app_title);
  const isTitle = (text) => text?.toLowerCase() === title?.toLowerCase();
  const description = toPlainText(metadata.longDescription) ?? toPlainText(metadata.description);
  const offline = attributes.CanRunOffline?.value;
  return {
    namespace: getText(metadata.namespace),
    version: getText(game.asset_infos?.Windows?.build_version),
    description: isTitle(description) || description === getText(metadata.title) ? null : description,
    achievements: game.achievements?.total_achievements || null,
    cloudSaves: Object.keys(attributes).some((key) => key.startsWith('CloudSaveFolder')),
    offline: offline === undefined ? null : offline === 'true',
  };
}

async function fetchJson(fetchImpl, url) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`A loja Epic retornou HTTP ${response.status}.`);
  }
  return response.json();
}

function mapStoreProduct(product) {
  const page = product?.pages?.find((candidate) => candidate?.type === 'productHome');
  if (!page?.data) {
    return null;
  }
  const { about, meta, requirements } = page.data;
  const systems = Array.isArray(requirements?.systems) ? requirements.systems : [];
  const windows = systems.find((system) => system?.systemType === 'Windows');
  const releaseDate = getText(meta?.releaseDate);
  return {
    description: toPlainText(about?.description) ?? toPlainText(about?.shortDescription),
    developer: getText(about?.developerAttribution),
    publisher: getText(about?.publisherAttribution),
    releaseDate: releaseDate && !Number.isNaN(Date.parse(releaseDate)) ? releaseDate : null,
    tags: (Array.isArray(meta?.tags) ? meta.tags : []).filter((tag) => getText(tag)),
    requirements: (Array.isArray(windows?.details) ? windows.details : [])
      .map((detail) => ({
        title: getText(detail?.title),
        minimum: getText(detail?.minimum),
        recommended: getText(detail?.recommended),
      }))
      .filter((detail) => detail.title && (detail.minimum || detail.recommended)),
  };
}

let productMapping = null;

async function fetchStoreDetails(namespace, fetchImpl = globalThis.fetch) {
  productMapping ??= fetchJson(fetchImpl, `${STORE_CONTENT_URL}/content/productmapping`);
  let mapping;
  try {
    mapping = await productMapping;
  } catch (error) {
    productMapping = null;
    throw error;
  }
  const slug =
    mapping && Object.hasOwn(mapping, namespace) ? getText(mapping[namespace]) : null;
  if (!slug) {
    return null;
  }
  return mapStoreProduct(
    await fetchJson(
      fetchImpl,
      `${STORE_CONTENT_URL}/pt-BR/content/products/${encodeURIComponent(slug)}`,
    ),
  );
}

async function getStoreDetails(database, gameId, namespace, fetchImpl) {
  const cached = database
    .prepare('SELECT store_json, store_checked_at FROM epic_game_details WHERE game_id = ?')
    .get(gameId);
  const cachedDetails = cached?.store_json ? JSON.parse(cached.store_json) : null;
  if (
    cached?.store_checked_at &&
    Date.now() - Date.parse(cached.store_checked_at) < STORE_CACHE_MS
  ) {
    return cachedDetails;
  }
  if (!namespace) {
    return cachedDetails;
  }

  let details;
  try {
    details = await fetchStoreDetails(namespace, fetchImpl);
  } catch (error) {
    // A página do jogo continua útil sem os dados da loja.
    console.error('Não foi possível consultar a página do jogo na loja Epic.', error);
    return cachedDetails;
  }
  database
    .prepare(
      `INSERT INTO epic_game_details (game_id, store_json, store_checked_at)
       VALUES (?, ?, ?)
       ON CONFLICT (game_id) DO UPDATE SET
         store_json = excluded.store_json,
         store_checked_at = excluded.store_checked_at`,
    )
    .run(gameId, details ? JSON.stringify(details) : null, new Date().toISOString());
  return details;
}

async function getEpicGameDetails(database, cacheDirectory, game, fetchImpl) {
  const local = await readLocalDetails(cacheDirectory, game.external_id);
  const store = await getStoreDetails(database, game.id, local?.namespace, fetchImpl);
  return {
    description: store?.description ?? local?.description ?? null,
    developer: store?.developer ?? null,
    publisher: store?.publisher ?? null,
    releaseDate: store?.releaseDate ?? null,
    tags: store?.tags ?? [],
    requirements: store?.requirements ?? [],
    version: local?.version ?? null,
    achievements: local?.achievements ?? null,
    cloudSaves: local?.cloudSaves ?? false,
    offline: local?.offline ?? null,
  };
}

function parseGameSize(serialized) {
  let info;
  try {
    info = JSON.parse(serialized);
  } catch {
    throw new Error('O Legendary retornou uma resposta inválida para o tamanho do jogo.');
  }
  const downloadSize = info?.manifest?.download_size;
  const diskSize = info?.manifest?.disk_size;
  return Number.isSafeInteger(downloadSize) && Number.isSafeInteger(diskSize)
    ? { downloadSize, diskSize }
    : null;
}

async function getEpicGameSize(database, session, game) {
  const local = await readLocalDetails(session.cacheDirectory, game.external_id);
  const version = local?.version ?? null;
  const cached = database
    .prepare(
      'SELECT download_size, disk_size, size_version FROM epic_game_details WHERE game_id = ?',
    )
    .get(game.id);
  if (version && cached?.size_version === version) {
    return { downloadSize: cached.download_size, diskSize: cached.disk_size };
  }

  const size = parseGameSize(await session.run(['info', game.external_id, '--json']));
  if (size && version) {
    database
      .prepare(
        `INSERT INTO epic_game_details (game_id, download_size, disk_size, size_version)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (game_id) DO UPDATE SET
           download_size = excluded.download_size,
           disk_size = excluded.disk_size,
           size_version = excluded.size_version`,
      )
      .run(game.id, size.downloadSize, size.diskSize, version);
  }
  return size;
}

module.exports = {
  getEpicGameDetails,
  getEpicGameSize,
  mapStoreProduct,
  toPlainText,
};
