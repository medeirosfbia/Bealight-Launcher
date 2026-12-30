import { useEffect } from 'react';
import { CloudSaves } from './CloudSaves';
import { Cover } from './Cover';
import { EpicGameDetails } from './EpicGameDetails';
import type { GameDialog } from './GameDialogs';
import { formatSize, getSizeFacts } from './format';
import { Icon } from './icons';
import { GameNote } from './GameNote';
import { SteamGameDetails } from './SteamGameDetails';
import { getInstaller, getStoreName, isSteam, type Game, type GameCopy, type GameSize, type LabelFilter, type Labels } from './types';
import type { Notify } from './Toasts';
import type { GameActions } from './useGameActions';

interface Props {
  game: Game;
  connected: boolean | null;
  actions: GameActions;
  size: GameSize | undefined;
  freeSpace: number | null;
  backLabel: string;
  onCopy: (copy: GameCopy) => void;
  onBack: () => void;
  onFavorite: (game: Game) => void;
  labels: Labels | null;
  onSkipSuggestion: (game: Game) => void;
  notify: Notify;
  onNote: (game: Game, note: string) => Promise<boolean>;
  onCollections: (game: Game) => void;
  onLabel: (label: Partial<LabelFilter>) => void;
  onOpenAccounts: () => void;
  onDialog: (dialog: GameDialog) => void;
}

export function GamePage(props: Props) {
  const { game, connected, actions, size, freeSpace, onBack, onFavorite, onOpenAccounts, onDialog } = props;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const { action, target, progress } = actions;
  const isEpic = game.platform.toLowerCase() === 'epic';
  const isExternal = game.platform === 'external';
  const installed = game.installed === 1;
  const installer = getInstaller(game);
  let installedMark = 'Instalado';
  if (installer !== null) {
    installedMark = `Instalado pelo ${installer}`;
  } else if (isExternal) {
    installedMark = 'Adicionado à Steam';
  }
  // Operação em andamento neste jogo; em outro jogo, só bloqueia os botões.
  const viewedAction = target?.id === game.id ? action : null;
  const lowSpace = size?.disk !== undefined && freeSpace !== null && size.disk > freeSpace;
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
        disabled={
          installed ? !actions.canLaunch(game, connected) : connected !== true || action !== null
        }
        onClick={() =>
          installed ? void actions.launch(game) : onDialog({ kind: 'install', game })
        }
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
    <>
      <button
        type="button"
        className="secondary-button favorite-toggle"
        aria-pressed={game.favorite === 1}
        onClick={() => onFavorite(game)}
      >
        <Icon name="star" />
        {game.favorite === 1 ? 'Nos favoritos' : 'Favoritar'}
      </button>
      {!game.is_dlc && (
        <button
          type="button"
          className="secondary-button"
          onClick={() => props.onCollections(game)}
        >
          <Icon name="collections" />
          Coleções
        </button>
      )}
    </>
  );
  const ownCollections =
    props.labels?.collections.filter(({ id }) => game.collections.includes(id)) ?? [];
  const storeCategories =
    props.labels?.categories.filter(
      ({ id, group }) => group !== 'history' && id !== 'none' && game.categories.includes(id),
    ) ?? [];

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
          {props.backLabel}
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
            {installed && <p className="installed-mark">{installedMark}</p>}
            {ownCollections.length + storeCategories.length > 0 && (
              <div className="game-labels" role="group" aria-label="Coleções e categorias">
                {ownCollections.map(({ id, name }) => (
                  <button
                    key={id}
                    type="button"
                    className="own"
                    onClick={() => props.onLabel({ collection: id })}
                  >
                    {name}
                  </button>
                ))}
                {storeCategories.map(({ id, name }) => (
                  <button key={id} type="button" onClick={() => props.onLabel({ category: id })}>
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="game-body">
        {game.copies.length > 1 && (
          <div className="game-copies" role="group" aria-label="Suas cópias deste jogo">
            {game.copies.map((copy) => (
              <button
                key={copy.id}
                type="button"
                aria-pressed={copy.id === game.id}
                onClick={() => props.onCopy(copy)}
              >
                <strong>{getStoreName(copy.platform)}</strong>
                <span>{copy.title}</span>
                <span className={copy.installed === 1 ? 'installed-mark' : undefined}>
                  {copy.installed === 1 ? 'Instalado' : 'Não instalado'}
                </span>
              </button>
            ))}
          </div>
        )}
        {(isEpic || isExternal) && !game.is_dlc && (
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
              installed &&
              !game.installed_by && (
                <>
                  {window.biblioteca?.usesWine && (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={action !== null}
                      onClick={() => onDialog({ kind: 'settings', game })}
                    >
                      Opções do Wine
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={action !== null}
                    onClick={() => onDialog({ kind: 'uninstall', game })}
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
        {isSteam(game) && !installed && size?.disk !== undefined && (
          <p className={lowSpace ? 'notice warning' : 'install-size'}>
            {size.download !== undefined && `Baixa ${formatSize(size.download)} e ocupa `}
            {size.download === undefined && 'Ocupa '}
            {formatSize(size.disk)}.{' '}
            {freeSpace !== null && `Você tem ${formatSize(freeSpace)} livres.`}
            {lowSpace && ' Libere espaço antes de instalar.'}
          </p>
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
        {game.skip_suggestion === 1 && (
          <p className="notice">
            Este jogo não aparece em “O que jogar”.{' '}
            <button
              type="button"
              className="link-button"
              onClick={() => props.onSkipSuggestion(game)}
            >
              Voltar a sugerir
            </button>
          </p>
        )}
        {installer !== null && (
          <p className="notice">
            Jogar usa as configurações e os saves do {installer}. Para desinstalar, use o{' '}
            {installer}.
          </p>
        )}
        {isExternal && installer === null && (
          <p className="notice">
            Jogar abre pela Steam, com as configurações de lá. Para remover, use a Steam.
          </p>
        )}
        {isEpic && installer === null && connected === false && (
          <p className="notice warning">
            Conecte sua conta Epic para instalar ou abrir jogos.{' '}
            <button type="button" className="link-button" onClick={onOpenAccounts}>
              Ir para Contas
            </button>
          </p>
        )}

        {!game.is_dlc && (
          // As cópias dividem a nota, então trocar de cópia não fecha o texto.
          <GameNote
            key={`note-${Math.min(...game.copies.map(({ id }) => id))}`}
            game={game}
            onSave={props.onNote}
          />
        )}

        {isEpic && !game.is_dlc && installed && !game.installed_by && (
          <CloudSaves
            key={`saves-${game.id}`}
            game={game}
            connected={connected === true}
            disabled={action !== null || runState !== null}
            notify={props.notify}
            onConflict={actions.showSavesConflict}
          />
        )}

        {isEpic && !game.is_dlc && window.biblioteca ? (
          <EpicGameDetails
            key={game.id}
            gameId={game.id}
            connected={connected === true}
            installed={installed}
            installedBy={game.installed_by}
            installPath={game.install_path}
            measured={size}
            fallbackDescription={game.description}
          />
        ) : isSteam(game) ? (
          <SteamGameDetails game={game} size={size} freeSpace={freeSpace} />
        ) : isExternal ? (
          <dl className="game-facts">
            {getSizeFacts(true, size, null).map(([label, value]) => value && (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            <div>
              <dt>Instalado em</dt>
              <dd>{game.install_path}</dd>
            </div>
          </dl>
        ) : (
          <p className="game-description">
            {game.description ?? 'Nenhuma descrição foi fornecida pela loja.'}
          </p>
        )}
      </div>
    </section>
  );
}
