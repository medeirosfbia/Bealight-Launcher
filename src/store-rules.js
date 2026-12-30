const STORES = new Map([
  ['epic', { home: 'https://store.epicgames.com/pt-BR/', domain: 'epicgames.com' }],
  [
    'steam',
    { home: 'https://store.steampowered.com/?l=brazilian', domain: 'steampowered.com' },
  ],
]);
function getStore(storeId) {
  const store = STORES.get(storeId);
  if (!store) {
    throw new TypeError('Loja inválida.');
  }
  return store;
}

function parseHttps(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

function belongsToStore(url, store) {
  const host = parseHttps(url)?.hostname;
  return host === store.domain || Boolean(host?.endsWith(`.${store.domain}`));
}

function parseBounds(bounds, zoom) {
  const values = ['x', 'y', 'width', 'height'].map((key) => bounds?.[key]);
  if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 20000)) {
    throw new TypeError('A área da loja é inválida.');
  }
  const [x, y, width, height] = values.map((value) => Math.round(value * zoom));
  return { x, y, width, height };
}

// Decide o que fazer com um link que pede uma janela nova. Páginas da própria loja
// abrem no mesmo lugar; pop-ups de pagamento e login precisam de uma janela ligada à
// página; o resto vai para o navegador do sistema.
function chooseWindowAction({ url, disposition }, store) {
  if (disposition === 'new-window') {
    return url === 'about:blank' || parseHttps(url) ? 'popup' : 'deny';
  }
  if (belongsToStore(url, store)) {
    return 'same-view';
  }
  return parseHttps(url) ? 'browser' : 'deny';
}

module.exports = { chooseWindowAction, getStore, parseBounds, parseHttps };
