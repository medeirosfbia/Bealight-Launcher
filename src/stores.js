const { WebContentsView, shell } = require('electron');
const { chooseWindowAction, getStore, parseBounds, parseHttps } = require('./store-rules');

// O resto (câmera, localização, notificações, abrir outros programas) é negado.
const ALLOWED_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write']);

// Mostra as lojas dentro da janela. Cada uma roda isolada: sem preload, em sandbox e
// com sessão própria, sem acesso ao app nem à credencial usada pelo Legendary.
class StoreViews {
  // findOwned(storeId, url, title) diz quais cópias do jogo mostrado a pessoa já tem.
  constructor(window, findOwned) {
    this.window = window;
    this.findOwned = findOwned;
    this.views = new Map();
    this.current = null;
    // Sem a página do app, ninguém pediria para esconder a loja.
    window.webContents.on('did-navigate', () => this.hide());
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
  }

  hide() {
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
    const entry = { view, error: null, failedUrl: null };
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
      owned: entry.error ? [] : this.findOwned(storeId, url, title),
      loading: contents.isLoading(),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      error: entry.error,
    });
  }
}

module.exports = { StoreViews };
