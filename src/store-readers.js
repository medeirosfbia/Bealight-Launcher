const { parseHttps } = require('./store-rules');

const MAX_ITEMS = 200;

// Estes trechos só leem a página e devolvem uma lista de { appId, slug, title }. Rodam em
// um mundo isolado: o código do site não os vê nem altera.
const STEAM_PACKAGE = `
  [...document.querySelectorAll('.tab_item[data-ds-appid]')].flatMap((item) => {
    const ids = item.dataset.dsAppid.split(',');
    const title = item.querySelector('.tab_item_name')?.textContent.trim() ?? '';
    return ids.map((appId) => ({ appId, title: ids.length === 1 ? title : '' }));
  })`;

// Só vale o que tem "Remover" ao lado: a página também mostra recomendações.
const STEAM_CART = `
  (() => {
    const tags = 'div, button, a, span';
    const links = 'a[href*="/app/"]';
    const isRemove = (node) =>
      !node.children.length && /^(Remover|Remove)$/.test(node.textContent.trim());
    return [...document.querySelectorAll(tags)].filter(isRemove).flatMap((button) => {
      let row = button;
      while (row && !row.querySelector(links)) {
        row = row.parentElement;
      }
      if (!row || [...row.querySelectorAll(tags)].filter(isRemove).length !== 1) {
        return [];
      }
      return [...row.querySelectorAll(links)].map((link) => {
        const [, , appId, slug] = link.pathname.split('/');
        return { appId, slug };
      });
    });
  })()`;

const EPIC_BUNDLE = `
  [...document.querySelectorAll('h2')]
    .filter((title) => /^(O que está incluído|What.s included)$/i.test(title.textContent.trim()))
    .flatMap((title) => [...(title.closest('section')?.querySelectorAll('a[href*="/p/"]') ?? [])])
    .map((link) => ({ title: link.innerText.trim().split('\\n')[0] }))`;

// Diz como ler os jogos da página, ou null quando ela não é um pacote nem um carrinho.
function getPageReader(storeId, url) {
  const address = parseHttps(url);
  if (storeId === 'steam' && address?.hostname === 'store.steampowered.com') {
    if (/^\/cart\/?$/.test(address.pathname)) {
      return { kind: 'cart', code: STEAM_CART };
    }
    if (/^\/(?:bundle|sub)\/\d+/.test(address.pathname)) {
      return { kind: 'bundle', code: STEAM_PACKAGE };
    }
  }
  if (storeId === 'epic' && address?.hostname === 'store.epicgames.com') {
    // Na Epic, pacotes e jogos usam o mesmo endereço; um jogo comum só devolve nada.
    if (/^\/(?:[a-z]{2}(?:-[A-Za-z]+)?\/)?(?:p|bundles)\/[^/]+/.test(address.pathname)) {
      return { kind: 'bundle', code: EPIC_BUNDLE };
    }
  }
  return null;
}

function getText(value) {
  return typeof value === 'string' ? value.slice(0, 300) : '';
}

// O conteúdo vem de um site, então nada além do formato esperado passa daqui.
function parseItems(value) {
  const items = new Map();
  for (const item of Array.isArray(value) ? value.slice(0, MAX_ITEMS) : []) {
    const appId = /^[1-9]\d{0,9}$/.test(item?.appId) ? item.appId : null;
    const title = getText(item?.title) || getText(item?.slug).replace(/_/g, ' ');
    if (appId || title) {
      items.set(appId ?? title, { appId, title });
    }
  }
  return [...items.values()];
}

module.exports = { getPageReader, parseItems };
