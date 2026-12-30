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

// Cópias que a pessoa já tem do jogo mostrado na loja.
function findOwnedCopies(database, storeId, url, title) {
  const page = parseProductPage(storeId, url, title);
  if (!page) {
    return [];
  }
  const fullTitle = normalizeTitle(page.title);
  const baseTitle = getBaseTitle(fullTitle);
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
    .flatMap((game) => {
      const ownTitle = normalizeTitle(game.title);
      let matches;
      if (game.platform !== storeId) {
        matches = baseTitle !== '' && getBaseTitle(ownTitle) === baseTitle;
      } else {
        // Na mesma loja, uma edição diferente é outro produto.
        matches = page.appId
          ? game.external_id === page.appId
          : fullTitle !== '' && ownTitle === fullTitle;
      }
      return matches
        ? {
            id: game.id,
            platform: game.platform,
            title: game.title,
            sameTitle: ownTitle === fullTitle,
            family: game.access_types === 'family_shared',
          }
        : [];
    });
}

module.exports = { findOwnedCopies };
