import { useEffect, useRef, useState } from 'react';
import { describeSavesResult, type SavesChoice, type SavesConflict } from './CloudSaves';
import { getErrorMessage } from './errors';
import type { GameRun } from './GameNotice';
import type { InstallChoice } from './InstallDialog';
import { getInstaller, opensInSteam, type Game, type SteamAction } from './types';
import type { Notify } from './Toasts';
import type { UninstallChoice } from './UninstallDialog';

export type GameActions = ReturnType<typeof useGameActions>;

interface Options {
  notify: Notify;
  viewedGameId: number | null;
  onGameChange: (gameId: number, change: Partial<Game>) => void;
  onLibraryChange: () => void;
}

export function useGameActions({ notify, viewedGameId, onGameChange, onLibraryChange }: Options) {
  const [action, setAction] = useState<'install' | 'launch' | 'uninstall' | null>(null);
  const [target, setTarget] = useState<Game | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [runs, setRuns] = useState<Record<number, GameRun>>({});
  const [notice, setNotice] = useState<GameRun | null>(null);
  const [savesConflict, setSavesConflict] = useState<{
    game: Game;
    conflict: SavesConflict;
    launching: boolean;
  } | null>(null);
  const viewed = useRef(viewedGameId);
  viewed.current = viewedGameId;

  useEffect(() => {
    // Só há uma operação por vez, então o progresso é sempre o do jogo em andamento.
    return window.biblioteca?.onEpicGameProgress(({ percent }) => setProgress(percent));
  }, []);

  useEffect(
    () => window.biblioteca?.onEpicSavesMessage(({ type, text }) => notify(type, text)),
    [],
  );

  useEffect(() => {
    if (!window.biblioteca) {
      return;
    }
    const unsubscribe = window.biblioteca.onEpicGameRun((run) => {
      setRuns((current) => ({ ...current, [run.gameId]: run }));
      setNotice((current) => {
        if (run.message) {
          return run;
        }
        return run.state === 'ended' && current?.gameId === run.gameId ? null : current;
      });
    });
    void window.biblioteca
      .getRunningEpicGames()
      .then((running) =>
        setRuns((current) => ({
          ...Object.fromEntries(running.map((run) => [run.gameId, run])),
          ...current,
        })),
      )
      .catch((reason: unknown) => {
        console.error('Não foi possível consultar os jogos abertos.', reason);
      });
    return unsubscribe;
  }, []);

  // A pessoa pode abrir outro jogo durante a operação; nesse caso, o aviso diz de
  // qual jogo se trata.
  const describeFor = (game: Game, text: string) =>
    viewed.current === game.id ? text : `${game.title}: ${text}`;

  const begin = (name: 'install' | 'launch' | 'uninstall', game: Game) => {
    setAction(name);
    setTarget(game);
    setProgress(null);
  };

  const finish = () => {
    setAction(null);
    setTarget(null);
    setProgress(null);
  };

  // A Steam cuida do resto na janela dela, então aqui só dá para dizer que o pedido foi feito.
  const openSteam = async (game: Game, steamAction: SteamAction) => {
    try {
      await window.biblioteca?.openSteamGame(game.id, steamAction);
      notify(
        'success',
        describeFor(
          game,
          steamAction === 'play' ? 'Abrindo pela Steam…' : 'Continue na janela da Steam.',
        ),
      );
      if (steamAction === 'play') {
        onLibraryChange();
      }
    } catch (reason) {
      console.error('Não foi possível abrir a Steam.', reason);
      notify('error', describeFor(game, getErrorMessage(reason, 'Não foi possível abrir a Steam.')));
    }
  };

  const launch = async (game: Game, skipSaves = false) => {
    if (opensInSteam(game)) {
      await openSteam(game, 'play');
      return;
    }
    begin('launch', game);
    setNotice(null);
    try {
      const installer = getInstaller(game);
      if (installer === null) {
        const result = await window.biblioteca?.launchEpicGame(game.id, { skipSaves });
        if (result?.conflict) {
          setSavesConflict({ game, conflict: result.conflict, launching: true });
        }
      } else {
        await window.biblioteca?.launchWithInstaller(game.id);
        notify('success', describeFor(game, `Abrindo pelo ${installer}…`));
        onLibraryChange();
      }
    } catch (reason) {
      console.error('Não foi possível iniciar o jogo.', reason);
      notify('error', describeFor(game, getErrorMessage(reason, 'Não foi possível iniciar o jogo.')));
    } finally {
      finish();
    }
  };

  const resolveSaves = async (choice: SavesChoice) => {
    if (!savesConflict || !window.biblioteca) {
      return;
    }
    const { game, launching } = savesConflict;
    setSavesConflict(null);
    try {
      const result = await window.biblioteca.syncEpicSaves(game.id, choice);
      if (result.state === 'conflict') {
        // Os saves mudaram enquanto a pessoa decidia.
        setSavesConflict({ game, conflict: result, launching });
        return;
      }
      notify('success', describeFor(game, describeSavesResult(result)!));
    } catch (reason) {
      console.error('Não foi possível sincronizar os saves.', reason);
      notify(
        'error',
        describeFor(game, getErrorMessage(reason, 'Não foi possível sincronizar os saves.')),
      );
      return;
    }
    if (launching) {
      await launch(game);
    }
  };

  const install = async (game: Game, choice: InstallChoice) => {
    if (!window.biblioteca) {
      return;
    }
    begin('install', game);
    try {
      const result = await window.biblioteca.installEpicGame(game.id, choice);
      if (result.cancelled) {
        notify(
          'success',
          describeFor(
            game,
            'Instalação cancelada. Ao instalar de novo, o download continua de onde parou.',
          ),
        );
        return;
      }
      notify('success', describeFor(game, result.warning ?? 'Jogo instalado.'));
      onGameChange(game.id, { installed: 1 });
      onLibraryChange();
      try {
        const games = await window.biblioteca.listGames({ store: 'epic' });
        const updated = games.find((item) => item.id === game.id);
        if (updated) {
          onGameChange(game.id, updated);
        }
      } catch (reason) {
        console.error('Não foi possível recarregar os detalhes do jogo instalado.', reason);
      }
    } catch (reason) {
      console.error('Não foi possível instalar o jogo.', reason);
      notify('error', describeFor(game, getErrorMessage(reason, 'Não foi possível instalar o jogo.')));
    } finally {
      finish();
    }
  };

  const uninstall = async (game: Game, choice: UninstallChoice) => {
    if (!window.biblioteca) {
      return;
    }
    begin('uninstall', game);
    try {
      const result = await window.biblioteca.uninstallEpicGame(game.id, choice);
      if (result.cancelled) {
        notify('success', describeFor(game, 'Desinstalação cancelada.'));
        return;
      }
      onGameChange(game.id, { installed: 0, install_path: null });
      notify('success', describeFor(game, ['Jogo desinstalado.', ...result.warnings].join(' ')));
      onLibraryChange();
    } catch (reason) {
      console.error('Não foi possível desinstalar o jogo.', reason);
      notify(
        'error',
        describeFor(game, getErrorMessage(reason, 'Não foi possível desinstalar o jogo.')),
      );
    } finally {
      finish();
    }
  };

  const cancelInstall = () => {
    void window.biblioteca?.cancelEpicGameOperation().catch((reason: unknown) => {
      console.error('Não foi possível cancelar a instalação.', reason);
      notify('error', 'Não foi possível cancelar a instalação.');
    });
  };

  const stop = (gameId: number) => {
    void window.biblioteca?.stopEpicGame(gameId).catch((reason: unknown) => {
      console.error('Não foi possível encerrar o jogo.', reason);
      notify('error', getErrorMessage(reason, 'Não foi possível encerrar o jogo.'));
    });
  };

  const openLog = (gameId: number) => {
    void window.biblioteca?.openEpicGameLog(gameId).catch((reason: unknown) => {
      console.error('Não foi possível abrir o log do jogo.', reason);
      notify('error', getErrorMessage(reason, 'Não foi possível abrir o log do jogo.'));
    });
  };

  const getRunState = (gameId: number) => {
    const state = runs[gameId]?.state;
    return state === 'starting' || state === 'running' ? state : null;
  };

  // O Heroic e o programa da Epic usam a própria sessão, então dispensam a conta conectada aqui.
  const canLaunch = (game: Game, connected: boolean | null) =>
    action === null &&
    (opensInSteam(game) ||
      getInstaller(game) !== null ||
      (connected === true && getRunState(game.id) === null));

  return {
    action,
    target,
    progress,
    runs,
    notice,
    savesConflict,
    showSavesConflict: (game: Game, conflict: SavesConflict) =>
      setSavesConflict({ game, conflict, launching: false }),
    closeSavesConflict: () => setSavesConflict(null),
    resolveSaves,
    getRunState,
    canLaunch,
    launch,
    openSteam,
    install,
    uninstall,
    cancelInstall,
    stop,
    openLog,
    closeNotice: () => setNotice(null),
  };
}
