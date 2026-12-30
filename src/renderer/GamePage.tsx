import { useEffect, useState } from 'react';
import { Cover } from './Cover';
import { EpicGameDetails } from './EpicGameDetails';
import { Icon } from './icons';
import { InstallDialog } from './InstallDialog';
import { SteamGameDetails } from './SteamGameDetails';
import { getStoreName, isSteam, type Game } from './types';
import { UninstallDialog } from './UninstallDialog';
import type { GameActions } from './useGameActions';

interface Props {
  game: Game;
  connected: boolean | null;
  actions: GameActions;
  onBack: () => void;
  onFavorite: (game: Game) => void;
  onOpenAccounts: () => void;
}

export function GamePage({ game, connected, actions, onBack, onFavorite, onOpenAccounts }: Props) {
  const [dialog, setDialog] = useState<'install' | 'settings' | 'uninstall' | null>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const { action, target, progress } = actions;
  const isEpic = game.platform.toLowerCase() === 'epic';
  const installed = game.installed === 1;
  // Operação em andamento neste jogo; em outro jogo, só bloqueia os botões.
  const viewedAction = target?.id === game.id ? action : null;
  const runState = actions.getRunState(game.id);

  const mainAction =
    viewedAction === 'install' ? (
      <div
        className="install-progress"
        role="progressbar"
        aria-label="Progresso da instalação"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress ?? undefined}
      >
        <span className="install-progress-bar" style={{ width: `${progress ?? 0}%` }} />
        <span className="install-progress-label">
          {progress === null ? 'Preparando instalação…' : `Instalando… ${Math.round(progress)}%`}
        </span>
      </div>
    ) : (
      <button
        type="button"
        className="primary-button main-action"
        disabled={connected !== true || action !== null || runState !== null}
        onClick={() => (installed ? void actions.launch(game) : setDialog('install'))}
      >
        {installed && runState === null && <Icon name="play" />}
        {!installed
          ? 'Instalar'
          : runState === 'running'
            ? 'Em execução'
            : runState === 'starting' || viewedAction === 'launch'
              ? 'Abrindo…'
              : 'Jogar'}
      </button>
    );

  const favoriteButton = (
    <button
      type="button"
      className="secondary-button favorite-toggle"
      aria-pressed={game.favorite === 1}
      onClick={() => onFavorite(game)}
    >
      <Icon name="star" />
      {game.favorite === 1 ? 'Nos favoritos' : 'Favoritar'}
    </button>
  );

  return (
    <section className="game-page">
      <div className="game-hero">
        <Cover
          className="game-backdrop"
          url={game.cover_url}
          label=""
          widths={[960, 1280, 1920]}
          sizes="100vw"
        />
        <button type="button" className="hero-button" onClick={onBack}>
          <Icon name="back" />
          Biblioteca
        </button>
        <div className="game-stand">
          <Cover
            className="game-box"
            url={game.portrait_url ?? game.cover_url}
            label={game.title}
            widths={[400, 600, 800]}
            sizes="220px"
          />
          <div className="game-heading">
            <p className="game-origin">
              {[getStoreName(game.platform), game.developer].filter(Boolean).join(', ')}
            </p>
            <h2>{game.title}</h2>
            {installed && <p className="installed-mark">Instalado</p>}
          </div>
        </div>
      </div>

      <div className="game-body">
        {isEpic && !game.is_dlc && (
          <div className="game-actions">
            {mainAction}
            {viewedAction === 'install' ? (
              <button type="button" className="secondary-button" onClick={actions.cancelInstall}>
                Cancelar instalação
              </button>
            ) : runState !== null ? (
              <button
                type="button"
                className="secondary-button"
                onClick={() => actions.stop(game.id)}
              >
                Encerrar jogo
              </button>
            ) : (
              installed && (
                <>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={action !== null}
                    onClick={() => setDialog('settings')}
                  >
                    Opções do Wine
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={action !== null}
                    onClick={() => setDialog('uninstall')}
                  >
                    {viewedAction === 'uninstall' ? 'Desinstalando…' : 'Desinstalar'}
                  </button>
                </>
              )
            )}
            {favoriteButton}
          </div>
        )}
        {isEpic && Boolean(game.is_dlc) && (
          <p className="notice">Conteúdo adicional: a instalação é feita pelo jogo principal.</p>
        )}
        {isSteam(game) && (
          <div className="game-actions">
            <button
              type="button"
              className="primary-button main-action"
              onClick={() => void actions.openSteam(game, installed ? 'play' : 'install')}
            >
              {installed && <Icon name="play" />}
              {installed ? 'Jogar' : 'Instalar'}
            </button>
            {installed && (
              <button
                type="button"
                className="secondary-button"
                onClick={() => void actions.openSteam(game, 'uninstall')}
              >
                Desinstalar
              </button>
            )}
            {favoriteButton}
          </div>
        )}
        {runState === 'starting' && (
          <p className="notice" role="status">
            {actions.runs[game.id]?.step ??
              'Na primeira vez, preparar o jogo pode levar alguns minutos.'}
          </p>
        )}
        {isEpic && action !== null && viewedAction === null && (
          <p className="notice" role="status">
            Aguarde: há uma operação em andamento em {target?.title}.
          </p>
        )}
        {isEpic && connected === false && (
          <p className="notice warning">
            Conecte sua conta Epic para instalar ou abrir jogos.{' '}
            <button type="button" className="link-button" onClick={onOpenAccounts}>
              Ir para Contas
            </button>
          </p>
        )}

        {isEpic && !game.is_dlc && window.biblioteca ? (
          <EpicGameDetails
            key={game.id}
            gameId={game.id}
            connected={connected === true}
            installed={installed}
            installPath={game.install_path}
            fallbackDescription={game.description}
          />
        ) : isSteam(game) ? (
          <SteamGameDetails game={game} />
        ) : (
          <p className="game-description">
            {game.description ?? 'Nenhuma descrição foi fornecida pela loja.'}
          </p>
        )}
      </div>

      {dialog === 'uninstall' && (
        <UninstallDialog
          game={game}
          onClose={() => setDialog(null)}
          onUninstall={(choice) => {
            setDialog(null);
            void actions.uninstall(game, choice);
          }}
        />
      )}
      {(dialog === 'install' || dialog === 'settings') && (
        <InstallDialog
          mode={dialog}
          game={game}
          onClose={() => setDialog(null)}
          onInstall={(choice) => {
            setDialog(null);
            void actions.install(game, choice);
          }}
        />
      )}
    </section>
  );
}
