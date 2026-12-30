import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Cover } from './Cover';
import {
  EpicGameDetails,
  type EpicGameDetailsData,
  type EpicGameSize,
} from './EpicGameDetails';
import { getErrorMessage } from './errors';
import { GameNotice, type GameRun } from './GameNotice';
import {
  InstallDialog,
  type InstallChoice,
  type InstallOptions,
  type WineSettings,
} from './InstallDialog';
import {
  UninstallDialog,
  type UninstallChoice,
  type UninstallOptions,
} from './UninstallDialog';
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
  | 'settings'
  | 'game';

interface Game {
  id: number;
  platform: string;
  external_id: string;
  title: string;
  developer: string | null;
  description: string | null;
  cover_url: string | null;
  is_dlc: number;
  installed: number | null;
  install_path: string | null;
  playtime_minutes: number | null;
  favorite: number;
  access_types: string | null;
}

interface EpicSyncResult {
  added: number;
  updated: number;
  total: number;
}

interface EpicConnectionStatus {
  connected: boolean;
  loginInProgress: boolean;
  loginError: string | null;
  lastSync: { started_at: string; status: string } | null;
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
  game: 'Jogo',
};

type InstallationFilter = 'any' | 'installed' | 'not-installed';

const installationFilters: Array<{ id: InstallationFilter; label: string }> = [
  { id: 'any', label: 'Todos' },
  { id: 'installed', label: 'Instalados' },
  { id: 'not-installed', label: 'Não instalados' },
];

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
        installation?: InstallationFilter;
      }) => Promise<Game[]>;
      openExternalLink: (linkId: 'legendary-source') => Promise<void>;
      checkEpicEngine: () => Promise<{
        version: string;
        versionOutput: string;
        updateWarning: string | null;
      }>;
      getEpicStatus: () => Promise<EpicConnectionStatus>;
      beginEpicLogin: () => Promise<{ loginStarted: boolean }>;
      cancelEpicLogin: () => Promise<void>;
      syncEpicLibrary: () => Promise<EpicSyncResult>;
      disconnectEpic: () => Promise<void>;
      getEpicGameDetails: (gameId: number) => Promise<EpicGameDetailsData>;
      getEpicGameSize: (gameId: number) => Promise<EpicGameSize | null>;
      getEpicInstallOptions: (gameId: number) => Promise<InstallOptions>;
      saveEpicGameSettings: (gameId: number, settings: WineSettings) => Promise<void>;
      getDiskSpace: (directory: string) => Promise<{ free: number; total: number }>;
      chooseDirectory: (directory: string) => Promise<string | null>;
      installEpicGame: (gameId: number, choice: InstallChoice) => Promise<{
        cancelled: boolean;
        warning?: string;
      }>;
      getEpicUninstallOptions: (gameId: number) => Promise<UninstallOptions>;
      uninstallEpicGame: (gameId: number, choice: UninstallChoice) =>
        Promise<{ cancelled: boolean; warnings: string[] }>;
      getRunningEpicGames: () => Promise<GameRun[]>;
      stopEpicGame: (gameId: number) => Promise<void>;
      openEpicGameLog: (gameId: number) => Promise<void>;
      onEpicGameRun: (listener: (run: GameRun) => void) => () => void;
      launchEpicGame: (gameId: number) => Promise<{ cancelled: boolean }>;
      cancelEpicGameOperation: () => Promise<void>;
      onEpicGameProgress: (
        listener: (progress: { gameId: number; percent: number }) => void,
      ) => () => void;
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
  const [installation, setInstallation] = useState<InstallationFilter>('any');
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [loadingGames, setLoadingGames] = useState(false);
  const [checkingEpicEngine, setCheckingEpicEngine] = useState(false);
  const [epicEngineStatus, setEpicEngineStatus] = useState<string | null>(null);
  const [epicEngineError, setEpicEngineError] = useState<string | null>(null);
  const [epicConnected, setEpicConnected] = useState<boolean | null>(null);
  const [epicLoginStarted, setEpicLoginStarted] = useState(false);
  const [epicOperation, setEpicOperation] = useState<
    'login' | 'sync' | 'disconnect' | null
  >(null);
  const [epicMessage, setEpicMessage] = useState<string | null>(null);
  const [epicError, setEpicError] = useState<string | null>(null);
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [previousSection, setPreviousSection] = useState<LibrarySection>('all');
  const [gameAction, setGameAction] = useState<'install' | 'launch' | 'uninstall' | null>(null);
  const [gameActionTarget, setGameActionTarget] = useState<{ id: number; title: string } | null>(null);
  const [gameProgress, setGameProgress] = useState<number | null>(null);
  const [gameActionError, setGameActionError] = useState<string | null>(null);
  const [gameActionMessage, setGameActionMessage] = useState<string | null>(null);
  const [gameDialog, setGameDialog] = useState<'install' | 'settings' | 'uninstall' | null>(null);
  const [gameRuns, setGameRuns] = useState<Record<number, GameRun>>({});
  const [gameNotice, setGameNotice] = useState<GameRun | null>(null);
  const viewedGameId = useRef<number | null>(null);
  viewedGameId.current = section === 'game' ? selectedGame?.id ?? null : null;
  const loginMonitor = useRef(0);
  const initialEpicSync = useRef(false);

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
      .listGames({ section: filter, search, installation })
      .then(setGames)
      .catch((error: unknown) => {
        console.error('Não foi possível carregar os jogos.', error);
        setLibraryError('Não foi possível carregar esta lista de jogos.');
      })
      .finally(() => setLoadingGames(false));
  }, [section, search, installation, libraryRefresh]);

  const showEpicDetails =
    Boolean(window.biblioteca) &&
    selectedGame?.platform.toLowerCase() === 'epic' &&
    !selectedGame.is_dlc;
  const isLibrarySection = section in sectionFilters;

  const synchronizeEpicLibrary = async () => {
    if (!window.biblioteca) {
      setEpicError('A sincronização da Epic exige o aplicativo Electron.');
      return;
    }

    setEpicOperation('sync');
    setEpicError(null);
    setEpicMessage(null);
    let result: EpicSyncResult;
    try {
      result = await window.biblioteca.syncEpicLibrary();
    } catch (error) {
      console.error('Não foi possível sincronizar a biblioteca Epic.', error);
      setEpicError(
        getErrorMessage(error, 'Não foi possível sincronizar a biblioteca Epic.'),
      );
      setEpicMessage('A conta está conectada, mas a sincronização não foi concluída.');
      setEpicOperation(null);
      return;
    }

    setEpicMessage(
      `Sincronização concluída: ${result.total} jogos, ${result.added} novos e ${result.updated} atualizados.`,
    );
    setLibraryRefresh((current) => current + 1);
    try {
      setStatus(await window.biblioteca.getStatus());
    } catch (error) {
      console.error('A biblioteca Epic foi atualizada, mas o resumo não pôde ser recarregado.', error);
      setBackendError('Os jogos foram sincronizados, mas o resumo da biblioteca não pôde ser atualizado.');
    } finally {
      setEpicOperation(null);
    }
  };

  const monitorEpicLogin = async (monitorId: number) => {
    if (!window.biblioteca) {
      return;
    }

    for (let attempt = 0; attempt < 300; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      if (monitorId !== loginMonitor.current) {
        return;
      }

      try {
        const result = await window.biblioteca.getEpicStatus();
        if (result.loginInProgress) {
          continue;
        }
        if (result.connected) {
          setEpicConnected(true);
          setEpicLoginStarted(false);
          setEpicMessage('Conta conectada. Atualizando sua biblioteca…');
          initialEpicSync.current = true;
          await synchronizeEpicLibrary();
          return;
        }
        setEpicLoginStarted(false);
        setEpicError(
          result.loginError ??
            'O login foi encerrado antes de conectar a conta Epic.',
        );
        return;
      } catch (error) {
        console.error('Não foi possível verificar o login Epic.', error);
        setEpicLoginStarted(false);
        setEpicError(
          getErrorMessage(error, 'Não foi possível verificar o login Epic.'),
        );
        return;
      }
    }

    if (monitorId === loginMonitor.current) {
      setEpicLoginStarted(false);
      setEpicError('O login Epic excedeu o tempo limite.');
      void window.biblioteca.cancelEpicLogin();
    }
  };

  useEffect(() => {
    if (section !== 'settings' && section !== 'epic' && section !== 'game') {
      return;
    }
    if (!window.biblioteca) {
      if (section === 'epic') {
        setEpicConnected(false);
      }
      return;
    }

    void window.biblioteca
      .getEpicStatus()
      .then((result) => {
        setEpicConnected(result.connected);
        if (result.loginError) {
          setEpicError(result.loginError);
        }
        if (result.loginInProgress && !epicLoginStarted) {
          setEpicLoginStarted(true);
          const monitorId = ++loginMonitor.current;
          void monitorEpicLogin(monitorId);
        }
        if (
          result.connected &&
          !result.loginInProgress &&
          !result.lastSync &&
          !initialEpicSync.current
        ) {
          initialEpicSync.current = true;
          void synchronizeEpicLibrary();
        }
      })
      .catch((error: unknown) => {
        console.error('Não foi possível consultar a conexão Epic.', error);
        setEpicConnected(false);
        setEpicError(
          getErrorMessage(error, 'Não foi possível consultar a conexão Epic.'),
        );
      });
  }, [section]);

  useEffect(() => () => {
    loginMonitor.current += 1;
  }, []);

  useEffect(() => {
    if (!window.biblioteca) {
      return;
    }
    // Só há uma operação por vez, então o progresso é sempre o do jogo em andamento.
    return window.biblioteca.onEpicGameProgress(({ percent }) => setGameProgress(percent));
  }, []);

  useEffect(() => {
    if (!window.biblioteca) {
      return;
    }
    const unsubscribe = window.biblioteca.onEpicGameRun((run) => {
      setGameRuns((current) => ({ ...current, [run.gameId]: run }));
      setGameNotice((current) => {
        if (run.message) {
          return run;
        }
        return run.state === 'ended' && current?.gameId === run.gameId ? null : current;
      });
    });
    void window.biblioteca
      .getRunningEpicGames()
      .then((runs) =>
        setGameRuns((current) => ({
          ...Object.fromEntries(runs.map((run) => [run.gameId, run])),
          ...current,
        })),
      )
      .catch((error: unknown) => {
        console.error('Não foi possível consultar os jogos abertos.', error);
      });
    return unsubscribe;
  }, []);

  const stopGame = (gameId: number) => {
    void window.biblioteca?.stopEpicGame(gameId).catch((error: unknown) => {
      console.error('Não foi possível encerrar o jogo.', error);
      setGameActionError(getErrorMessage(error, 'Não foi possível encerrar o jogo.'));
    });
  };

  const openGameLog = (gameId: number) => {
    void window.biblioteca?.openEpicGameLog(gameId).catch((error: unknown) => {
      console.error('Não foi possível abrir o log do jogo.', error);
      setGameActionError(getErrorMessage(error, 'Não foi possível abrir o log do jogo.'));
    });
  };

  // A pessoa pode abrir outro jogo durante a operação; nesse caso, o aviso diz de
  // qual jogo se trata.
  const describeFor = (target: { id: number; title: string }, message: string) =>
    viewedGameId.current === target.id ? message : `${target.title}: ${message}`;

  const runGameAction = async (installChoice?: InstallChoice) => {
    const action = installChoice ? 'install' : 'launch';
    if (!window.biblioteca || !selectedGame) {
      return;
    }
    const target = selectedGame;
    setGameAction(action);
    setGameActionTarget(target);
    setGameProgress(null);
    setGameActionError(null);
    setGameActionMessage(null);
    if (!installChoice) {
      setGameNotice(null);
    }
    try {
      const result = installChoice
        ? await window.biblioteca.installEpicGame(target.id, installChoice)
        : await window.biblioteca.launchEpicGame(target.id);
      if (result.cancelled) {
        setGameActionMessage(
          describeFor(
            target,
            'Instalação cancelada. Ao instalar de novo, o download continua de onde parou.',
          ),
        );
      } else {
        setGameActionMessage(
          action === 'launch'
            ? null
            : describeFor(
                target,
                'warning' in result && typeof result.warning === 'string'
                  ? result.warning
                  : 'Jogo instalado.',
              ),
        );
        setLibraryRefresh((current) => current + 1);
        if (action === 'install') {
          setSelectedGame((game) =>
            game?.id === target.id ? { ...game, installed: 1 } : game,
          );
          try {
            const updatedGames = await window.biblioteca.listGames({
              section: 'epic',
              search: '',
            });
            const updatedGame = updatedGames.find((game) => game.id === target.id);
            if (updatedGame) {
              setSelectedGame((game) => (game?.id === target.id ? updatedGame : game));
            }
          } catch (error) {
            console.error('Não foi possível recarregar os detalhes do jogo instalado.', error);
          }
        }
        try {
          setStatus(await window.biblioteca.getStatus());
        } catch (error) {
          console.error('A operação do jogo terminou, mas o resumo não pôde ser atualizado.', error);
        }
      }
    } catch (error) {
      console.error(`Não foi possível ${action === 'install' ? 'instalar' : 'iniciar'} o jogo.`, error);
      setGameActionError(
        describeFor(target, getErrorMessage(error, 'A operação do jogo falhou.')),
      );
    } finally {
      setGameAction(null);
      setGameActionTarget(null);
      setGameProgress(null);
    }
  };

  const uninstallGame = async (choice: UninstallChoice) => {
    if (!window.biblioteca || !selectedGame) {
      return;
    }
    const target = selectedGame;
    setGameAction('uninstall');
    setGameActionTarget(target);
    setGameActionError(null);
    setGameActionMessage(null);
    try {
      const result = await window.biblioteca.uninstallEpicGame(target.id, choice);
      if (result.cancelled) {
        setGameActionMessage(describeFor(target, 'Desinstalação cancelada.'));
        return;
      }
      setSelectedGame((game) =>
        game?.id === target.id ? { ...game, installed: 0, install_path: null } : game,
      );
      setGameActionMessage(
        describeFor(target, ['Jogo desinstalado.', ...result.warnings].join(' ')),
      );
      setLibraryRefresh((current) => current + 1);
      setStatus(await window.biblioteca.getStatus());
    } catch (error) {
      console.error('Não foi possível desinstalar o jogo.', error);
      setGameActionError(
        describeFor(target, getErrorMessage(error, 'Não foi possível desinstalar o jogo.')),
      );
    } finally {
      setGameAction(null);
      setGameActionTarget(null);
    }
  };

  // Operação em andamento no jogo aberto; em outro jogo, só bloqueia os botões.
  const viewedRun = selectedGame ? gameRuns[selectedGame.id] : undefined;
  const viewedRunState =
    viewedRun?.state === 'starting' || viewedRun?.state === 'running' ? viewedRun.state : null;
  const viewedAction = gameActionTarget?.id === selectedGame?.id ? gameAction : null;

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
                setInstallation('any');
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
            <h2>{section === 'game' ? selectedGame?.title ?? 'Jogo' : sectionTitles[section]}</h2>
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
                Escolha uma seção na lateral para consultar seus jogos. Conecte
                a Epic em Configurações para importar sua biblioteca e mantê-la
                atualizada.
              </p>
            </section>
          </>
        )}

        {isLibrarySection && (
          <>
            <div className="library-toolbar">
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
              {section !== 'installed' && (
                <div className="filter-group" role="group" aria-label="Filtrar por instalação">
                  {installationFilters.map((filter) => (
                    <button
                      key={filter.id}
                      type="button"
                      aria-pressed={installation === filter.id}
                      onClick={() => setInstallation(filter.id)}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>
              )}
              <button
                className="secondary-button refresh-button"
                disabled={
                  loadingGames ||
                  (section === 'epic' &&
                    (epicOperation !== null || epicConnected !== true))
                }
                onClick={() => {
                  if (section === 'epic') {
                    void synchronizeEpicLibrary();
                  } else {
                    setLibraryRefresh((current) => current + 1);
                  }
                }}
              >
                {section === 'epic' && epicOperation === 'sync'
                  ? 'Sincronizando…'
                  : 'Atualizar biblioteca'}
              </button>
            </div>
            {section === 'epic' && epicMessage && (
              <div className="sync-message" role="status">{epicMessage}</div>
            )}
            {section === 'epic' && epicError && (
              <div className="backend-warning" role="alert">{epicError}</div>
            )}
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
                  <article
                    className={`game-card ${game.installed === 1 ? 'installed' : ''}`.trim()}
                    key={game.id}
                  >
                    <button
                      className="game-card-open"
                      onClick={() => {
                        setSelectedGame(game);
                        setPreviousSection(section);
                        setGameActionError(null);
                        setGameActionMessage(null);
                        setSection('game');
                      }}
                    >
                      <Cover
                        url={game.cover_url}
                        widths={[320, 480, 640, 960]}
                        sizes="340px"
                      />
                      {game.installed === 1 && (
                        <span className="installed-badge">Instalado</span>
                      )}
                      <div className="game-card-details">
                        <h3>{game.title}</h3>
                        <span>{game.platform}</span>
                      </div>
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <section className="empty-state">
                <h3>Nenhum jogo nesta lista</h3>
                <p>
                  {search
                    ? 'Não encontramos jogos com esse nome.'
                    : installation !== 'any'
                      ? installation === 'installed'
                        ? 'Nenhum jogo desta seção está instalado.'
                        : 'Todos os jogos desta seção estão instalados.'
                    : section === 'epic'
                      ? epicConnected === true
                        ? epicMessage?.startsWith('Sincronização concluída')
                          ? 'A sincronização terminou, mas nenhum jogo foi retornado pela Epic.'
                          : 'Ainda não há jogos carregados. Use “Atualizar biblioteca” para sincronizar.'
                        : epicConnected === false
                          ? 'Conecte sua conta Epic em Configurações para buscar seus jogos.'
                          : 'Verificando a conexão com a Epic…'
                      : 'Importe os catálogos existentes para preencher esta seção.'}
                </p>
              </section>
            )}
          </>
        )}

        {section === 'game' && selectedGame && (
          <section className="game-detail">
            <button className="secondary-button detail-back" onClick={() => setSection(previousSection)}>
              Voltar à biblioteca
            </button>
            <div className="game-detail-layout">
              <Cover
                className="game-detail-cover"
                url={selectedGame.cover_url}
                widths={[640, 960, 1280, 1920]}
                sizes="(max-width: 700px) 100vw, 50vw"
              />
              <div className="game-detail-info">
                <p className="eyebrow">
                  {selectedGame.platform} · {selectedGame.installed ? 'Instalado' : 'Não instalado'}
                </p>
                <h3>{selectedGame.title}</h3>
                <p className="game-developer">{selectedGame.developer ?? 'Desenvolvedor não informado'}</p>
                {!showEpicDetails && (
                  <p className="game-description">
                    {selectedGame.description ?? 'Nenhuma descrição foi fornecida pela loja.'}
                  </p>
                )}
                {selectedGame.install_path && (
                  <p className="install-location">Instalado em: {selectedGame.install_path}</p>
                )}
                {selectedGame.platform.toLowerCase() === 'epic' ? (
                  <>
                    {selectedGame.is_dlc ? (
                      <p className="integration-status">Conteúdo adicional: instalação pelo jogo principal.</p>
                    ) : (
                      <div className="game-actions">
                        {viewedAction === 'install' ? (
                          <div
                            className="install-progress"
                            role="progressbar"
                            aria-label="Progresso da instalação"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={gameProgress ?? undefined}
                          >
                            <span
                              className="install-progress-bar"
                              style={{ width: `${gameProgress ?? 0}%` }}
                            />
                            <span className="install-progress-label">
                              {gameProgress === null
                                ? 'Preparando instalação…'
                                : `Instalando… ${Math.round(gameProgress)}%`}
                            </span>
                          </div>
                        ) : (
                          <button
                            className={`primary-button main-action ${
                              selectedGame.installed === 1 ? 'play' : ''
                            }`.trim()}
                            disabled={
                              epicConnected !== true ||
                              gameAction !== null ||
                              viewedRunState !== null
                            }
                            onClick={() => {
                              if (selectedGame.installed === 1) {
                                void runGameAction();
                              } else {
                                setGameDialog('install');
                              }
                            }}
                          >
                            {selectedGame.installed !== 1
                              ? 'Instalar'
                              : viewedRunState === 'running'
                                ? 'Em execução'
                                : viewedRunState === 'starting' || viewedAction === 'launch'
                                  ? 'Abrindo…'
                                  : 'Jogar'}
                          </button>
                        )}
                        <div className="minor-actions">
                          {viewedAction === 'install' ? (
                            <button
                              className="minor-button"
                              onClick={() => {
                                void window.biblioteca?.cancelEpicGameOperation().catch((error: unknown) => {
                                  console.error('Não foi possível cancelar a instalação.', error);
                                  setGameActionError('Não foi possível cancelar a instalação.');
                                });
                              }}
                            >
                              Cancelar instalação
                            </button>
                          ) : viewedRunState !== null ? (
                            <button
                              className="minor-button"
                              onClick={() => stopGame(selectedGame.id)}
                            >
                              Encerrar jogo
                            </button>
                          ) : selectedGame.installed === 1 && (
                            <>
                              <button
                                className="minor-button"
                                disabled={gameAction !== null}
                                onClick={() => setGameDialog('settings')}
                              >
                                Opções do Wine
                              </button>
                              <button
                                className="minor-button"
                                disabled={gameAction !== null}
                                onClick={() => setGameDialog('uninstall')}
                              >
                                {viewedAction === 'uninstall' ? 'Desinstalando…' : 'Desinstalar'}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                    {viewedRunState === 'starting' && (
                      <p className="game-action-message" role="status">
                        {viewedRun?.step ?? 'Na primeira vez, preparar o jogo pode levar alguns minutos.'}
                      </p>
                    )}
                    {gameAction !== null && viewedAction === null && (
                      <p className="game-action-message" role="status">
                        Aguarde: há uma operação em andamento em {gameActionTarget?.title}.
                      </p>
                    )}
                    {epicConnected === false && (
                      <p className="integration-error">Conecte sua conta Epic em Configurações para instalar ou iniciar jogos.</p>
                    )}
                  </>
                ) : (
                  <p className="integration-status">
                    A instalação e inicialização de jogos Steam ainda não estão configuradas.
                  </p>
                )}
                {gameActionError && <p className="integration-error" role="alert">{gameActionError}</p>}
                {gameActionMessage && <p className="game-action-message" role="status">{gameActionMessage}</p>}
              </div>
            </div>
            {gameDialog === 'uninstall' && (
              <UninstallDialog
                game={selectedGame}
                onClose={() => setGameDialog(null)}
                onUninstall={(choice) => {
                  setGameDialog(null);
                  void uninstallGame(choice);
                }}
              />
            )}
            {(gameDialog === 'install' || gameDialog === 'settings') && (
              <InstallDialog
                mode={gameDialog}
                game={selectedGame}
                onClose={() => setGameDialog(null)}
                onInstall={(choice) => {
                  setGameDialog(null);
                  void runGameAction(choice);
                }}
              />
            )}
            {showEpicDetails && (
              <EpicGameDetails
                key={selectedGame.id}
                gameId={selectedGame.id}
                connected={epicConnected === true}
                installed={selectedGame.installed === 1}
                fallbackDescription={selectedGame.description}
              />
            )}
          </section>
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
                  Login em janela isolada, sem copiar códigos. Depois de conectar,
                  o Legendary sincroniza sua biblioteca automaticamente; você
                  também pode atualizá-la quando quiser.
                </p>
                <p className="legal-notice">
                  Usa o Legendary, programa separado sob a licença
                  GPL-3.0-or-later. Código-fonte:{' '}
                  <button
                    type="button"
                    role="link"
                    className="link-button"
                    disabled={!window.biblioteca}
                    onClick={() => {
                      void window.biblioteca
                        ?.openExternalLink('legendary-source')
                        .catch((error: unknown) => {
                          console.error('Não foi possível abrir o link do Legendary.', error);
                          setEpicError('Não foi possível abrir o link no navegador.');
                        });
                    }}
                  >
                    github.com/legendary-gl/legendary
                  </button>
                  .
                </p>
                <p className="legal-notice">
                  Este aplicativo não é afiliado à Epic Games nem endossado por
                  ela. O Legendary não é um cliente oficial: o uso pode estar
                  sujeito a restrições nos termos da Epic, com possível risco
                  para a sua conta.
                </p>
              </div>
              <div className="integration-actions">
                <span className="integration-status">
                  {!window.biblioteca
                    ? 'Disponível no app desktop'
                    : epicLoginStarted
                      ? 'Login em andamento'
                      : epicConnected === null
                        ? 'Verificando conexão…'
                        : epicConnected
                          ? 'Conta conectada'
                          : 'Não conectado'}
                </span>
                <button
                  className="secondary-button"
                  disabled={!window.biblioteca || checkingEpicEngine || epicOperation !== null}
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
                          getErrorMessage(error, 'Não foi possível preparar o Legendary.'),
                        );
                      })
                      .finally(() => setCheckingEpicEngine(false));
                  }}
                >
                  {checkingEpicEngine ? 'Verificando…' : 'Instalar / verificar Legendary'}
                </button>
                {epicEngineStatus && <span className="integration-status">{epicEngineStatus}</span>}
                {epicConnected ? (
                  <>
                    <button
                      className="secondary-button"
                      disabled={!window.biblioteca || epicOperation !== null}
                      onClick={() => void synchronizeEpicLibrary()}
                    >
                      {epicOperation === 'sync' ? 'Sincronizando…' : 'Sincronizar biblioteca'}
                    </button>
                    <button
                      className="secondary-button"
                      disabled={!window.biblioteca || epicOperation !== null || epicLoginStarted}
                      onClick={() => {
                        if (
                          !window.biblioteca ||
                          !window.confirm(
                            'Desconectar a conta Epic deste dispositivo? Os jogos e o histórico local serão preservados.',
                          )
                        ) {
                          return;
                        }
                        setEpicOperation('disconnect');
                        setEpicError(null);
                        void window.biblioteca
                          .disconnectEpic()
                          .then(() => {
                            setEpicConnected(false);
                            setEpicMessage('Conta desconectada. Sua biblioteca local foi preservada.');
                          })
                          .catch((error: unknown) => {
                            console.error('Não foi possível desconectar a conta Epic.', error);
                            setEpicError(
                              getErrorMessage(error, 'Não foi possível desconectar a conta Epic.'),
                            );
                          })
                          .finally(() => setEpicOperation(null));
                      }}
                    >
                      {epicOperation === 'disconnect' ? 'Desconectando…' : 'Desconectar neste dispositivo'}
                    </button>
                  </>
                ) : epicLoginStarted ? (
                  <>
                    <p className="login-progress">
                      Conclua o login na janela segura da Epic. A biblioteca será
                      sincronizada automaticamente.
                    </p>
                    <button
                      className="secondary-button"
                      disabled={epicOperation !== null}
                      onClick={() => {
                        if (!window.biblioteca) {
                          return;
                        }
                        loginMonitor.current += 1;
                        void window.biblioteca
                          .cancelEpicLogin()
                          .then(() => {
                            setEpicLoginStarted(false);
                            setEpicError(null);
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
                    disabled={!window.biblioteca || epicOperation !== null || epicConnected === null}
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
                            'Conclua o login na janela segura aberta pelo Legendary.',
                          );
                          const monitorId = ++loginMonitor.current;
                          void monitorEpicLogin(monitorId);
                        })
                        .catch((error: unknown) => {
                          console.error('Não foi possível iniciar a conexão Epic.', error);
                          setEpicError(
                            getErrorMessage(error, 'Não foi possível iniciar a conexão Epic.'),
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
      {gameNotice && (
        <GameNotice
          run={gameNotice}
          onStop={() => {
            setGameNotice(null);
            stopGame(gameNotice.gameId);
          }}
          onOpenLog={() => openGameLog(gameNotice.gameId)}
          onClose={() => setGameNotice(null)}
        />
      )}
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
