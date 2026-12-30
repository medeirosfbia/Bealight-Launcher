const { getBaseTitle, normalizeTitle } = require('./game-groups');
const { parseHttps } = require('./store-rules');

// Descobre de qual jogo é a página aberta na loja, só pelo endereço e pelo título dela.
function parseProductPage(storeId, url, title) {
  const address = parseHttps(url);
  if (storeId === 'steam' && address?.hostname === 'store.steampowered.com') {
    const [, appId, slug] = /^\/app\/(\d+)(?:\/([^/]+))?/.exec(address.pathname) ?? [];
    // Em oferta, o título vira "Economize 90% em Nome no Steam".
    const name = /^(?:(?:Economize|Save) \d+% (?:em|on) )?(.+) (?:no|on) Steam$/.exec(title)?.[1];
    return appId ? { appId, title: name ?? slug?.replace(/_/g, ' ') ?? '' } : null;
  }
  if (storeId === 'epic' && address?.hostname === 'store.epicgames.com') {
    const isProduct = /^\/(?:[a-z]{2}(?:-[A-Za-z]+)?\/)?p\/[^/]+/.test(address.pathname);
    const name = /^(.+?) \| .*Epic Games/.exec(title)?.[1];
    return isProduct && name ? { appId: null, title: name } : null;
  }
  return null;
}

function listOwnedGames(database) {
  return database
    .prepare(
      `SELECT g.id, g.platform, g.external_id, g.title,
              GROUP_CONCAT(DISTINCT ar.access_type) AS access_types
       FROM games g
       LEFT JOIN access_records ar ON ar.game_id = g.id
       WHERE g.platform IN ('epic', 'steam') AND g.is_dlc = 0
       GROUP BY g.id
       ORDER BY g.id`,
    )
    .all()
    .map((game) => ({
      ...game,
      fullTitle: normalizeTitle(game.title),
      // Os endereços da Steam trazem o nome sem o "&".
      slugTitle: normalizeTitle(game.title.replace(/&/g, ' ')),
    }));
}

function findCopies(ownedGames, storeId, { appId, title }) {
  const fullTitle = normalizeTitle(title);
  const baseTitle = getBaseTitle(fullTitle);
  return ownedGames
    .filter((game) => {
      if (game.platform === storeId && appId) {
        return game.external_id === appId;
      }
      if (fullTitle === '') {
        return false;
      }
      // Na mesma loja, uma edição diferente é outro produto.
      return game.platform === storeId
        ? game.fullTitle === fullTitle
        : [game.fullTitle, game.slugTitle].some((own) => getBaseTitle(own) === baseTitle);
    })
    .map((game) => ({
      id: game.id,
      platform: game.platform,
      title: game.title,
      sameTitle: game.fullTitle === fullTitle,
      family: game.access_types === 'family_shared',
    }));
}

// O que a pessoa já tem do que a loja está mostrando: um jogo, um pacote ou o carrinho.
// "list" é o conteúdo lido de um pacote ou carrinho, quando a página é um deles.
function findOwnership(database, storeId, { url, title, list }) {
  let kind = 'product';
  let items = [parseProductPage(storeId, url, title)].filter(Boolean);
  if (list?.items.length > 0) {
    ({ kind, items } = list);
  }
  if (items.length === 0) {
    return null;
  }
  const ownedGames = listOwnedGames(database);
  const games = items
    .map((item) => findCopies(ownedGames, storeId, item))
    .filter((copies) => copies.length > 0);
  return games.length > 0 ? { kind, total: items.length, games } : null;
}

module.exports = { findOwnership };
