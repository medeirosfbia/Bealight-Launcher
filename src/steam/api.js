const API = 'https://api.steampowered.com';
const ASSETS = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const TIMEOUT_MS = 20_000;
const STORE_BATCH = 50;
const GAME = 0;
const SOFTWARE = 6;

// A chave vai no endereço, como a Steam exige; por isso ele nunca entra em mensagens.
async function requestOwnedGames({ key, steamId }, includeFree, fetchImpl) {
  const url = new URL('/IPlayerService/GetOwnedGames/v1/', API);
  url.search = new URLSearchParams({
    key,
    steamid: steamId,
    include_appinfo: '1',
    include_played_free_games: includeFree ? '1' : '0',
  }).toString();
  let response;
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error('Não foi possível falar com a Steam. Confira sua conexão.');
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('A Steam recusou a chave. Confira se ela foi copiada inteira e ainda existe.');
  }
  if (response.status === 429) {
    throw new Error('A Steam limitou as consultas por agora. Tente de novo mais tarde.');
  }
  if (!response.ok) {
    throw new Error(`A Steam não respondeu como esperado (código ${response.status}).`);
  }
  const games = (await response.json())?.response?.games;
  if (!Array.isArray(games)) {
    throw new Error(
      'A Steam não mostrou os jogos desta conta. A chave precisa ser da mesma conta, ou os detalhes dos jogos precisam estar públicos no perfil.',
    );
  }
  return games.filter((game) => Number.isSafeInteger(game?.appid) && game.appid > 0);
}

// Jogos gratuitos só aparecem quando pedidos, e é assim que se distinguem dos comprados.
async function getOwnedGames(account, fetchImpl = fetch) {
  const [all, bought] = await Promise.all([
    requestOwnedGames(account, true, fetchImpl),
    requestOwnedGames(account, false, fetchImpl),
  ]);
  const boughtIds = new Set(bought.map((game) => game.appid));
  return all.map((game) => ({ ...game, free: !boughtIds.has(game.appid) }));
}

function assetUrl(assets, name) {
  const format = assets?.asset_url_format;
  return typeof format === 'string' && typeof assets[name] === 'string'
    ? new URL(format.replace('${FILENAME}', assets[name]), ASSETS).href
    : null;
}

function mapStoreItem(item) {
  return {
    title: item.name || null,
    description: item.basic_info?.short_description || null,
    developer:
      item.basic_info?.developers?.map((company) => company.name).join(', ') || null,
    coverUrl: assetUrl(item.assets, 'library_hero') ?? assetUrl(item.assets, 'header'),
    portraitUrl:
      assetUrl(item.assets, 'library_capsule_2x') ?? assetUrl(item.assets, 'library_capsule'),
    isGame: item.type === GAME,
    isSoftware: item.type === SOFTWARE,
  };
}

async function requestStoreItems(appIds, dataRequest, fetchImpl) {
  const url = new URL('/IStoreBrowseService/GetItems/v1/', API);
  url.searchParams.set(
    'input_json',
    JSON.stringify({
      ids: appIds.map((appid) => ({ appid })),
      context: { language: 'brazilian', country_code: 'BR' },
      data_request: dataRequest,
    }),
  );
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`A loja Steam respondeu com o código ${response.status}.`);
  }
  const items = (await response.json())?.response?.store_items;
  return Array.isArray(items) ? items.filter((item) => item?.success === 1) : [];
}

// Capas e descrições são um complemento: sem elas a biblioteca ainda é útil.
async function getStoreItems(appIds, fetchImpl = fetch) {
  const batches = [];
  for (let start = 0; start < appIds.length; start += STORE_BATCH) {
    batches.push(appIds.slice(start, start + STORE_BATCH));
  }
  const found = new Map();
  let failed = false;
  const results = await Promise.allSettled(
    batches.map((batch) =>
      requestStoreItems(batch, { include_assets: true, include_basic_info: true }, fetchImpl),
    ),
  );
  for (const result of results) {
    if (result.status === 'rejected') {
      failed = true;
      console.error('Não foi possível consultar parte da loja Steam.', result.reason);
      continue;
    }
    for (const item of result.value) {
      found.set(item.appid, mapStoreItem(item));
    }
  }
  return { items: found, failed };
}

// Etiquetas da comunidade, com os votos, e os modos de jogo de cada item.
async function getStoreTags(appIds, fetchImpl = fetch) {
  const items = await requestStoreItems(
    appIds,
    { include_tag_count: 20, include_categories: true },
    fetchImpl,
  );
  return new Map(
    items.map((item) => [
      item.appid,
      {
        tags: (item.tags ?? []).map(({ tagid, weight }) => [tagid, weight]),
        players: item.categories?.supported_player_categoryids ?? [],
      },
    ]),
  );
}

// Busca pública da loja: só o nome do jogo é enviado, sem a conta da pessoa.
async function searchStore(term, fetchImpl = fetch) {
  const url = new URL('https://store.steampowered.com/api/storesearch/');
  url.search = new URLSearchParams({ term, l: 'english', cc: 'US' }).toString();
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`A busca da Steam respondeu com o código ${response.status}.`);
  }
  const items = (await response.json())?.items;
  return (Array.isArray(items) ? items : []).filter(
    (item) => Number.isSafeInteger(item?.id) && typeof item.name === 'string',
  );
}

module.exports = { getOwnedGames, getStoreItems, getStoreTags, searchStore };
