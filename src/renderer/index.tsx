import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

interface LibraryStatus {
  total: number;
  installed: number;
  platforms: Array<{ platform: string; count: number }>;
  lastSync: { started_at: string; status: string } | null;
}

type LibrarySection =
  | 'home'
  | 'all'
  | 'steam'
  | 'epic'
  | 'family'
  | 'free'
  | 'installed'
  | 'favorites'
  | 'settings';

interface Game {
  id: number;
  platform: string;
  external_id: string;
  title: string;
  cover_url: string | null;
  is_dlc: number;
  installed: number | null;
  playtime_minutes: number | null;
  favorite: number;
  access_types: string | null;
}

interface EpicSyncResult {
  added: number;
  updated: number;
  total: number;
}

const navigation: Array<{ id: LibrarySection; label: string }> = [
  { id: 'home', label: 'Início' },
  { id: 'all', label: 'Todos os jogos' },
  { id: 'steam', label: 'Steam' },
  { id: 'epic', label: 'Epic Games' },
  { id: 'family', label: 'Família Steam' },
  { id: 'free', label: 'Gratuitos' },
  { id: 'installed', label: 'Instalados' },
  { id: 'favorites', label: 'Favoritos' },
  { id: 'settings', label: 'Configurações' },
];

const sectionTitles: Record<LibrarySection, string> = {
  home: 'Início',
  all: 'Todos os jogos',
  steam: 'Steam',
  epic: 'Epic Games',
  family: 'Família Steam',
  free: 'Jogos gratuitos',
  installed: 'Instalados',
  favorites: 'Favoritos',
  settings: 'Configurações',
};

const sectionFilters: Partial<Record<LibrarySection, string>> = {
  all: 'all',
  steam: 'steam',
  epic: 'epic',
  family: 'family',
  free: 'free',
  installed: 'installed',
  favorites: 'favorites',
};

declare global {
  interface Window {
    biblioteca?: {
      getStatus: () => Promise<LibraryStatus>;
      listGames: (filter: {
        section: string;
        search: string;
      }) => Promise<Game[]>;
      checkEpicEngine: () => Promise<{
        version: string;
        versionOutput: string;
        updateWarning: string | null;
      }>;
      getEpicStatus: () => Promise<{ connected: boolean }>;
      beginEpicLogin: () => Promise<{ loginUrl: string }>;
      completeEpicLogin: (code: string) => Promise<{ connected: boolean }>;
      cancelEpicLogin: () => Promise<void>;
      syncEpicLibrary: () => Promise<EpicSyncResult>;
    };
  }
}

function App() {
  const [section, setSection] = useState<LibrarySection>('home');
  const [status, setStatus] = useState<LibraryStatus | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [search, setSearch] = useState('');
  const [loadingGames, setLoadingGames] = useState(false);
  const [checkingEpicEngine, setCheckingEpicEngine] = useState(false);
  const [epicEngineStatus, setEpicEngineStatus] = useState<string | null>(null);
  const [epicEngineError, setEpicEngineError] = useState<string | null>(null);
  const [epicConnected, setEpicConnected] = useState<boolean | null>(null);
  const [epicLoginStarted, setEpicLoginStarted] = useState(false);
  const [epicOperation, setEpicOperation] = useState<'login' | 'sync' | null>(null);
  const [authorizationCode, setAuthorizationCode] = useState('');
  const [epicMessage, setEpicMessage] = useState<string | null>(null);
  const [epicError, setEpicError] = useState<string | null>(null);

  useEffect(() => {
    if (!window.biblioteca) {
      setBackendError(
        'O banco local só está disponível quando o aplicativo é executado no Electron.',
      );
      return;
    }

    void window.biblioteca
      .getStatus()
      .then(setStatus)
      .catch((error: unknown) => {
        console.error('Não foi possível carregar o resumo da biblioteca.', error);
        setBackendError('Não foi possível carregar os dados da biblioteca local.');
      });
  }, []);

  useEffect(() => {
    if (section !== 'settings' || !window.biblioteca) {
      return;
    }
    void window.biblioteca
      .getEpicStatus()
      .then((result) => setEpicConnected(result.connected))
      .catch((error: unknown) => {
        console.error('Não foi possível consultar a conexão Epic.', error);
        setEpicError(
          error instanceof Error ? error.message : 'Não foi possível consultar a conexão Epic.',
        );
      });
  }, [section]);

  useEffect(() => {
    const filter = sectionFilters[section];
    if (!filter) {
      setGames([]);
      setLibraryError(null);
      return;
    }

    if (!window.biblioteca) {
      setGames([]);
      return;
    }

    setLoadingGames(true);
    setLibraryError(null);
    void window.biblioteca
      .listGames({ section: filter, search })
      .then(setGames)
      .catch((error: unknown) => {
        console.error('Não foi possível carregar os jogos.', error);
        setLibraryError('Não foi possível carregar esta lista de jogos.');
      })
      .finally(() => setLoadingGames(false));
  }, [section, search]);

  const isLibrarySection = section in sectionFilters;

  return (
    <main className="shell">
      <aside className="sidebar">
        <h1>Biblioteca Unificada</h1>
        <nav>
          {navigation.map((item) => (
            <button
              key={item.id}
              className={section === item.id ? 'active' : ''}
              aria-current={section === item.id ? 'page' : undefined}
              onClick={() => {
                setSection(item.id);
                setSearch('');
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </aside>

      <section className="content">
        <header>
          <div>
            <p className="eyebrow">Biblioteca local</p>
            <h2>{sectionTitles[section]}</h2>
          </div>
        </header>

        {backendError && (
          <div className="backend-warning" role="status">
            {backendError}
          </div>
        )}

        {section === 'home' && (
          <>
            <div className="metrics">
              <article>
                <span>Total de jogos</span>
                <strong>{status?.total ?? '—'}</strong>
              </article>
              <article>
                <span>Instalados</span>
                <strong>{status?.installed ?? '—'}</strong>
              </article>
              <article>
                <span>Plataformas</span>
                <strong>{status?.platforms.length ?? '—'}</strong>
              </article>
              <article>
                <span>Última sincronização</span>
                <strong>
                  {status?.lastSync
                    ? new Date(status.lastSync.started_at).toLocaleString('pt-BR')
                    : 'Nunca'}
                </strong>
              </article>
            </div>
            <section className="empty-state">
              <h3>Bem-vinda à sua biblioteca</h3>
              <p>
                Escolha uma seção na lateral para consultar seus jogos. Os
                catálogos locais ainda precisam ser importados.
              </p>
            </section>
          </>
        )}

        {isLibrarySection && (
          <>
            <label className="search-field">
              <span>Buscar jogos</span>
              <input
                type="search"
                value={search}
                maxLength={120}
                placeholder="Digite o nome de um jogo"
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            {libraryError && (
              <div className="backend-warning" role="alert">
                {libraryError}
              </div>
            )}
            {loadingGames ? (
              <section className="empty-state" aria-live="polite">
                <p>Carregando jogos…</p>
              </section>
            ) : games.length > 0 ? (
              <div className="game-grid">
                {games.map((game) => (
                  <article className="game-card" key={game.id}>
                    {game.cover_url ? (
                      <img src={game.cover_url} alt="" loading="lazy" />
                    ) : (
                      <div className="cover-placeholder">Sem capa</div>
                    )}
                    <div className="game-card-details">
                      <h3>{game.title}</h3>
                      <span>{game.platform}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <section className="empty-state">
                <h3>Nenhum jogo nesta lista</h3>
                <p>
                  {search
                    ? 'Não encontramos jogos com esse nome.'
                    : 'Importe os catálogos existentes para preencher esta seção.'}
                </p>
              </section>
            )}
          </>
        )}

        {section === 'settings' && (
          <section className="settings-list">
            <article>
              <div>
                <h3>Steam</h3>
                <p>
                  A integração e a importação da biblioteca ainda não foram
                  configuradas.
                </p>
              </div>
              <span className="integration-status">Não conectado</span>
            </article>
            <article>
              <div>
                <h3>Epic Games</h3>
                <p>
                  Integração independente do Heroic pelo Legendary. A sessão é
                  armazenada com a proteção do sistema e usada apenas durante a
                  sincronização.
                </p>
              </div>
              <div className="integration-actions">
                <span className="integration-status">
                  {epicConnected === null
                    ? 'Verificando conexão…'
                    : epicConnected
                      ? 'Conta conectada'
                      : 'Não conectado'}
                </span>
                <button
                  className="secondary-button"
                  disabled={checkingEpicEngine || epicOperation !== null}
                  onClick={() => {
                    if (!window.biblioteca) {
                      setEpicEngineError(
                        'A verificação do Legendary exige o aplicativo Electron.',
                      );
                      return;
                    }

                    setCheckingEpicEngine(true);
                    setEpicEngineError(null);
                    void window.biblioteca
                      .checkEpicEngine()
                      .then((result) => {
                        setEpicEngineStatus(`Legendary ${result.version}`);
                        if (result.updateWarning) {
                          setEpicEngineError(result.updateWarning);
                        }
                      })
                      .catch((error: unknown) => {
                        console.error('Não foi possível preparar o Legendary.', error);
                        setEpicEngineError(
                          error instanceof Error
                            ? error.message
                            : 'Não foi possível preparar o Legendary.',
                        );
                      })
                      .finally(() => setCheckingEpicEngine(false));
                  }}
                >
                  {checkingEpicEngine ? 'Verificando…' : 'Instalar / verificar Legendary'}
                </button>
                {epicEngineStatus && <span className="integration-status">{epicEngineStatus}</span>}
                {epicConnected ? (
                  <button
                    className="secondary-button"
                    disabled={epicOperation !== null || epicConnected === null}
                    onClick={() => {
                      if (!window.biblioteca) {
                        return;
                      }
                      setEpicOperation('sync');
                      setEpicError(null);
                      setEpicMessage(null);
                      void window.biblioteca
                        .syncEpicLibrary()
                        .then((result) => {
                          setEpicMessage(
                            `Sincronização concluída: ${result.total} jogos, ${result.added} novos e ${result.updated} atualizados.`,
                          );
                          return window.biblioteca!.getStatus().then(setStatus);
                        })
                        .catch((error: unknown) => {
                          console.error('Não foi possível sincronizar a biblioteca Epic.', error);
                          setEpicError(
                            error instanceof Error
                              ? error.message
                              : 'Não foi possível sincronizar a biblioteca Epic.',
                          );
                        })
                        .finally(() => setEpicOperation(null));
                    }}
                  >
                    {epicOperation === 'sync' ? 'Sincronizando…' : 'Sincronizar biblioteca'}
                  </button>
                ) : epicLoginStarted ? (
                  <>
                    <label className="authorization-field">
                      <span>Código de autorização Epic</span>
                      <input
                        type="password"
                        autoComplete="off"
                        value={authorizationCode}
                        maxLength={4096}
                        onChange={(event) => setAuthorizationCode(event.target.value)}
                      />
                    </label>
                    <button
                      className="secondary-button"
                      disabled={epicOperation !== null || !authorizationCode.trim()}
                      onClick={() => {
                        if (!window.biblioteca) {
                          return;
                        }
                        setEpicOperation('login');
                        setEpicError(null);
                        void window.biblioteca
                          .completeEpicLogin(authorizationCode)
                          .then(() => {
                            setEpicConnected(true);
                            setEpicLoginStarted(false);
                            setAuthorizationCode('');
                            setEpicMessage('Conta Epic conectada com segurança.');
                          })
                          .catch((error: unknown) => {
                            console.error('Não foi possível conectar a conta Epic.', error);
                            setEpicError(
                              error instanceof Error
                                ? error.message
                                : 'Não foi possível conectar a conta Epic.',
                            );
                            setEpicLoginStarted(false);
                            setAuthorizationCode('');
                          })
                          .finally(() => setEpicOperation(null));
                      }}
                    >
                      {epicOperation === 'login' ? 'Conectando…' : 'Conectar conta'}
                    </button>
                    <button
                      className="secondary-button"
                      disabled={epicOperation !== null}
                      onClick={() => {
                        if (!window.biblioteca) {
                          return;
                        }
                        void window.biblioteca
                          .cancelEpicLogin()
                          .then(() => {
                            setEpicLoginStarted(false);
                            setAuthorizationCode('');
                            setEpicMessage('Conexão cancelada.');
                          })
                          .catch((error: unknown) => {
                            console.error('Não foi possível cancelar a conexão Epic.', error);
                            setEpicError('Não foi possível cancelar a conexão Epic.');
                          });
                      }}
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button
                    className="secondary-button"
                    disabled={epicOperation !== null || epicConnected === null}
                    onClick={() => {
                      if (!window.biblioteca) {
                        return;
                      }
                      setEpicOperation('login');
                      setEpicError(null);
                      void window.biblioteca
                        .beginEpicLogin()
                        .then(() => {
                          setEpicLoginStarted(true);
                          setEpicMessage(
                            'Entre na Epic no navegador aberto e cole o código de autorização aqui.',
                          );
                        })
                        .catch((error: unknown) => {
                          console.error('Não foi possível iniciar a conexão Epic.', error);
                          setEpicError(
                            error instanceof Error
                              ? error.message
                              : 'Não foi possível iniciar a conexão Epic.',
                          );
                        })
                        .finally(() => setEpicOperation(null));
                    }}
                  >
                    {epicOperation === 'login' ? 'Abrindo login…' : 'Conectar conta Epic'}
                  </button>
                )}
              </div>
              {epicEngineError && (
                <p className="integration-error" role="alert">
                  {epicEngineError}
                </p>
              )}
              {epicMessage && <p className="integration-message" role="status">{epicMessage}</p>}
              {epicError && <p className="integration-error" role="alert">{epicError}</p>}
            </article>
          </section>
        )}
      </section>
    </main>
  );
}

const root = createRoot(document.getElementById('root')!);
root.render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.hot) {
  import.meta.hot.dispose(() => root.unmount());
}
