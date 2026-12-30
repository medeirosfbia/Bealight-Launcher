const { WebContentsView, shell } = require('electron');
const { getPageReader, parseItems } = require('./store-readers');
const { chooseWindowAction, getStore, parseBounds, parseHttps } = require('./store-rules');

// O resto (câmera, localização, notificações, abrir outros programas) é negado.
const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write']);

// Pacotes e carrinho são montados aos poucos e mudam sem trocar de página.
const READ_INTERVAL_MS = 1500;
const READER_WORLD = 1001;

// Mostra as lojas dentro da janela. Cada uma roda isolada: sem preload, em sandbox e
// com sessão própria, sem acesso ao app nem à credencial usada pelo Legendary.
class StoreViews {
  // findOwnership(storeId, page) diz o que a pessoa já tem do que a página mostra.
  constructor(window, findOwnership) {
    this.window = window;
    this.findOwnership = findOwnership;
    this.readTimer = null;
    this.views = new Map();
    this.current = null;
    // Sem a página do app, ninguém pediria para esconder a loja.
    window.webContents.on('did-navigate', () => this.hide());
    window.on('closed', () => clearInterval(this.readTimer));
  }

  show(storeId, bounds) {
    const store = getStore(storeId);
    const area = parseBounds(bounds, this.window.webContents.getZoomFactor());
    if (this.current !== storeId) {
      this.hide();
    }
    let entry = this.views.get(storeId);
    if (!entry) {
      entry = this.create(storeId, store);
      this.views.set(storeId, entry);
      this.load(entry, store.home);
    }
    this.current = storeId;
    entry.view.setBounds(area);
    entry.view.webContents.setAudioMuted(false);
    entry.view.setVisible(!entry.error);
    this.report(storeId);
    this.readTimer ??= setInterval(() => void this.readPage(storeId), READ_INTERVAL_MS);
  }

  hide() {
    clearInterval(this.readTimer);
    this.readTimer = null;
    const entry = this.views.get(this.current);
    this.current = null;
    if (entry) {
      entry.view.setVisible(false);
      entry.view.webContents.setAudioMuted(true);
    }
  }

  navigate(storeId, action) {
    const store = getStore(storeId);
    const entry = this.views.get(storeId);
    if (!entry) {
      return;
    }
    const contents = entry.view.webContents;
    if (action === 'back') {
      contents.navigationHistory.goBack();
    } else if (action === 'forward') {
      contents.navigationHistory.goForward();
    } else if (action === 'reload') {
      if (entry.error) {
        this.load(entry, entry.failedUrl ?? store.home);
      } else {
        contents.reload();
      }
    } else if (action === 'home') {
      this.load(entry, store.home);
    } else if (action === 'browser') {
      const url = parseHttps(contents.getURL());
      void shell.openExternal(url?.href ?? store.home);
    } else {
      throw new TypeError('Ação inválida na loja.');
    }
  }

  load(entry, url) {
    // A falha é tratada em did-fail-load.
    entry.view.webContents.loadURL(url).catch(() => {});
  }

  create(storeId, store) {
    const webPreferences = {
      partition: `persist:store-${storeId}`,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    };
    const view = new WebContentsView({ webPreferences });
    const entry = { view, error: null, failedUrl: null, list: null, reading: false };
    const contents = view.webContents;
    view.setBackgroundColor('#0c1118');
    view.setVisible(false);
    this.window.contentView.addChildView(view);

    contents.session.setPermissionRequestHandler((_contents, permission, callback) =>
      callback(ALLOWED_PERMISSIONS.has(permission)),
    );
    contents.session.setPermissionCheckHandler((_contents, permission) =>
      ALLOWED_PERMISSIONS.has(permission),
    );
    contents.session.on('will-download', (event) => event.preventDefault());
    this.protect(contents, store, webPreferences);

    const report = () => this.report(storeId);
    contents.on('did-start-loading', report);
    contents.on('did-stop-loading', report);
    contents.on('page-title-updated', report);
    contents.on('did-navigate-in-page', report);
    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) {
        entry.error = null;
        view.setVisible(this.current === storeId);
        report();
      }
    });
    contents.on('did-fail-load', (_event, code, _description, url, isMainFrame) => {
      // -3 é uma navegação trocada por outra, e não uma falha.
      if (isMainFrame && code !== -3) {
        entry.error = 'Não foi possível carregar a loja. Verifique sua conexão.';
        entry.failedUrl = parseHttps(url)?.href ?? null;
        view.setVisible(false);
        report();
      }
    });
    return entry;
  }

  // Vale para a loja e para os pop-ups que ela abrir.
  protect(contents, store, webPreferences) {
    const onlyHttps = (event) => {
      if (!parseHttps(event.url)) {
        event.preventDefault();
      }
    };
    contents.on('will-navigate', onlyHttps);
    contents.on('will-redirect', onlyHttps);
    contents.setWindowOpenHandler((details) => {
      const action = chooseWindowAction(details, store);
      if (action === 'same-view') {
        contents.loadURL(details.url).catch(() => {});
      } else if (action === 'browser') {
        void shell.openExternal(details.url);
      } else if (action === 'popup') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: this.window,
            autoHideMenuBar: true,
            webPreferences,
          },
        };
      }
      return { action: 'deny' };
    });
    contents.on('did-create-window', (popup) =>
      this.protect(popup.webContents, store, webPreferences),
    );
  }

  async readPage(storeId) {
    const entry = this.views.get(storeId);
    const contents = entry?.view.webContents;
    if (!contents || contents.isDestroyed() || entry.reading || entry.error) {
      return;
    }
    const url = contents.getURL();
    const reader = getPageReader(storeId, url);
    if (!reader) {
      return;
    }
    entry.reading = true;
    try {
      const items = parseItems(
        await contents.executeJavaScriptInIsolatedWorld(READER_WORLD, [{ code: reader.code }]),
      );
      const list = { url, kind: reader.kind, items };
      if (!contents.isDestroyed() && JSON.stringify(list) !== JSON.stringify(entry.list)) {
        entry.list = list;
        this.report(storeId);
      }
    } catch (error) {
      console.error('Não foi possível ler os jogos da página da loja.', error);
    } finally {
      entry.reading = false;
    }
  }

  report(storeId) {
    const entry = this.views.get(storeId);
    if (!entry || this.window.isDestroyed()) {
      return;
    }
    const contents = entry.view.webContents;
    const url = contents.getURL();
    const title = contents.getTitle();
    this.window.webContents.send('store:state', {
      storeId,
      host: parseHttps(url)?.hostname ?? '',
      title,
      ownership: entry.error
        ? null
        : this.findOwnership(storeId, {
            url,
            title,
            list: entry.list?.url === url ? entry.list : null,
          }),
      loading: contents.isLoading(),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      error: entry.error,
    });
  }
}

module.exports = { StoreViews };
