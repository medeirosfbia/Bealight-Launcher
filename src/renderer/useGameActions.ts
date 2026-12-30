import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from './errors';
import type { GameRun } from './GameNotice';
import type { InstallChoice } from './InstallDialog';
import type { Game } from './types';
import type { UninstallChoice } from './UninstallDialog';

export type GameActions = ReturnType<typeof useGameActions>;

interface Options {
  viewedGameId: number | null;
  onGameChange: (gameId: number, change: Partial<Game>) => void;
  onLibraryChange: () => void;
}

export function useGameActions({ viewedGameId, onGameChange, onLibraryChange }: Options) {
  const [action, setAction] = useState<'install' | 'launch' | 'uninstall' | null>(null);
  const [target, setTarget] = useState<Game | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [runs, setRuns] = useState<Record<number, GameRun>>({});
  const [notice, setNotice] = useState<GameRun | null>(null);
  const viewed = useRef(viewedGameId);
  viewed.current = viewedGameId;

  useEffect(() => {
    // Só há uma operação por vez, então o progresso é sempre o do jogo em andamento.
    return window.biblioteca?.onEpicGameProgress(({ percent }) => setProgress(percent));
  }, []);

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
    setError(null);
    setMessage(null);
  };

  const finish = () => {
    setAction(null);
    setTarget(null);
    setProgress(null);
  };

  const launch = async (game: Game) => {
    begin('launch', game);
    setNotice(null);
    try {
      await window.biblioteca?.launchEpicGame(game.id);
    } catch (reason) {
      console.error('Não foi possível iniciar o jogo.', reason);
      setError(describeFor(game, getErrorMessage(reason, 'Não foi possível iniciar o jogo.')));
    } finally {
      finish();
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
        setMessage(
          describeFor(
            game,
            'Instalação cancelada. Ao instalar de novo, o download continua de onde parou.',
          ),
        );
        return;
      }
      setMessage(describeFor(game, result.warning ?? 'Jogo instalado.'));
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
      setError(describeFor(game, getErrorMessage(reason, 'Não foi possível instalar o jogo.')));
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
        setMessage(describeFor(game, 'Desinstalação cancelada.'));
        return;
      }
      onGameChange(game.id, { installed: 0, install_path: null });
      setMessage(describeFor(game, ['Jogo desinstalado.', ...result.warnings].join(' ')));
      onLibraryChange();
    } catch (reason) {
      console.error('Não foi possível desinstalar o jogo.', reason);
      setError(
        describeFor(game, getErrorMessage(reason, 'Não foi possível desinstalar o jogo.')),
      );
    } finally {
      finish();
    }
  };

  const cancelInstall = () => {
    void window.biblioteca?.cancelEpicGameOperation().catch((reason: unknown) => {
      console.error('Não foi possível cancelar a instalação.', reason);
      setError('Não foi possível cancelar a instalação.');
    });
  };

  const stop = (gameId: number) => {
    void window.biblioteca?.stopEpicGame(gameId).catch((reason: unknown) => {
      console.error('Não foi possível encerrar o jogo.', reason);
      setError(getErrorMessage(reason, 'Não foi possível encerrar o jogo.'));
    });
  };

  const openLog = (gameId: number) => {
    void window.biblioteca?.openEpicGameLog(gameId).catch((reason: unknown) => {
      console.error('Não foi possível abrir o log do jogo.', reason);
      setError(getErrorMessage(reason, 'Não foi possível abrir o log do jogo.'));
    });
  };

  const getRunState = (gameId: number) => {
    const state = runs[gameId]?.state;
    return state === 'starting' || state === 'running' ? state : null;
  };

  const clearFeedback = () => {
    setError(null);
    setMessage(null);
  };

  return {
    action,
    target,
    progress,
    error,
    message,
    runs,
    notice,
    getRunState,
    launch,
    install,
    uninstall,
    cancelInstall,
    stop,
    openLog,
    clearFeedback,
    closeNotice: () => setNotice(null),
  };
}
