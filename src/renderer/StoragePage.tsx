import { useEffect, useState } from 'react';
import { Cover } from './Cover';
import { getErrorMessage } from './errors';
import { formatSize } from './format';
import type { GameDialog } from './GameDialogs';
import type { OpenMenu } from './GameMenu';
import { StorageMeter } from './StorageMeter';
import { getInstaller, getStoreName, isSteam, type Disk, type Game, type StoreFilter } from './types';
import type { Notify } from './Toasts';
import type { GameActions } from './useGameActions';
import type { StorageState } from './useStorage';

interface Props {
  storage: StorageState;
  refresh: number;
  notify: Notify;
  connected: boolean | null;
  actions: GameActions;
  onOpen: (game: Game) => void;
  onDialog: (dialog: GameDialog) => void;
  onMenu: OpenMenu;
}

const stores: Array<{ id: StoreFilter; label: string }> = [
  { id: 'any', label: 'Todas as lojas' },
  { id: 'epic', label: 'Epic Games' },
  { id: 'steam', label: 'Steam' },
  { id: 'external', label: 'Outros' },
];

function DiskPanel({ disk, showPath }: { disk: Disk; showPath: boolean }) {
  const others = Math.max(0, disk.total - disk.free - disk.games);
  return (
    <section className="disk-panel" aria-label="Espaço no disco">
      <p>
        <strong>{formatSize(disk.free)} livres</strong> de {formatSize(disk.total)}
        {showPath && <span>{disk.path}</span>}
      </p>
      <StorageMeter disk={disk} />
      <ul>
        <li className="games">Jogos: {formatSize(disk.games)}</li>
        <li className="others">Outros arquivos: {formatSize(others)}</li>
        <li className="free">Livre: {formatSize(disk.free)}</li>
      </ul>
    </section>
  );
}

export function StoragePage(props: Props) {
  const { storage, refresh, connected, actions, onOpen, onDialog, onMenu } = props;
  const [games, setGames] = useState<Game[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showInstalled, setShowInstalled] = useState(true);
  const [store, setStore] = useState<StoreFilter>('any');

  useEffect(() => {
    let active = true;
    void window.biblioteca
      ?.listGames({ section: 'games' })
      .then((list) => active && setGames(list))
      .catch((error: unknown) => {
        console.error('Não foi possível carregar os jogos.', error);
        if (active) {
          setFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  const sizes = storage.info?.sizes ?? {};
  const getSize = (game: Game) =>
    showInstalled ? sizes[game.id]?.installed : sizes[game.id]?.disk;
  // Cada cópia ocupa o próprio espaço, então aqui elas aparecem separadas.
  const listed = (games ?? [])
    .flatMap((game) => game.copies.map((copy): Game => ({ ...copy, copies: game.copies })))
    .filter(
      (game) =>
        (game.installed === 1) === showInstalled && (store === 'any' || game.platform === store),
    )
    .sort(
      (first, second) =>
        (getSize(second) ?? -1) - (getSize(first) ?? -1) ||
        first.title.localeCompare(second.title, 'pt-BR'),
    );
  const largest = Math.max(1, ...listed.map((game) => getSize(game) ?? 0));
  const missing = showInstalled
    ? []
    : listed.filter(
        (game) =>
          game.platform === 'epic' &&
          sizes[game.id]?.disk === undefined &&
          !storage.unknown.has(game.id),
      );
  const freeSpace = storage.info?.disks[0]?.free ?? null;

  const describe = (game: Game): string => {
    const size = sizes[game.id];
    const details = [getStoreName(game.platform)];
    const installer = getInstaller(game);
    if (installer !== null) {
      details.push(`instalado pelo ${installer}`);
    }
    if (showInstalled && size?.extra) {
      details.push(`mais ${formatSize(size.extra)} de Proton e cache`);
    }
    if (!showInstalled && size?.download !== undefined) {
      details.push(`download de ${formatSize(size.download)}`);
    }
    return details.join(', ');
  };

  const openFolder = (game: Game) => {
    void window.biblioteca?.openGameFolder(game.id).catch((error: unknown) => {
      console.error('Não foi possível abrir a pasta do jogo.', error);
      props.notify('error', getErrorMessage(error, 'Não foi possível abrir a pasta do jogo.'));
    });
  };

  const renderAction = (game: Game) => {
    if (!showInstalled) {
      return (
        <button type="button" className="secondary-button" onClick={() => onOpen(game)}>
          Ver detalhes
        </button>
      );
    }
    if (game.platform === 'external') {
      return (
        <button
          type="button"
          className="secondary-button"
          aria-label={`Abrir a pasta de ${game.title}`}
          onClick={() => openFolder(game)}
        >
          Abrir pasta
        </button>
      );
    }
    if (game.installed_by) {
      return <span className="storage-hint">Desinstale pelo {getInstaller(game)}</span>;
    }
    const removing = actions.action === 'uninstall' && actions.target?.id === game.id;
    return (
      <button
        type="button"
        className="secondary-button"
        aria-label={`Desinstalar ${game.title}`}
        disabled={
          !isSteam(game) && (actions.action !== null || actions.getRunState(game.id) !== null)
        }
        onClick={() =>
          isSteam(game)
            ? void actions.openSteam(game, 'uninstall')
            : onDialog({ kind: 'uninstall', game })
        }
      >
        {removing ? 'Desinstalando…' : 'Desinstalar'}
      </button>
    );
  };

  return (
    <>
      <header className="page-header">
        <h2>Armazenamento</h2>
      </header>
      {storage.failed && (
        <p className="notice error" role="alert">
          Não foi possível verificar o espaço em disco.
        </p>
      )}
      {storage.info?.disks.map((disk, _index, disks) => (
        <DiskPanel key={disk.path} disk={disk} showPath={disks.length > 1} />
      ))}

      <div className="library-filters storage-filters">
        <div className="filter-group" role="group" aria-label="Filtrar por instalação">
          <button
            type="button"
            aria-pressed={showInstalled}
            onClick={() => setShowInstalled(true)}
          >
            Instalados
          </button>
          <button
            type="button"
            aria-pressed={!showInstalled}
            onClick={() => {
              setShowInstalled(false);
              // Um jogo de fora das lojas só existe aqui enquanto está instalado.
              setStore((current) => (current === 'external' ? 'any' : current));
            }}
          >
            Não instalados
          </button>
        </div>
        <select
          aria-label="Filtrar por loja"
          value={store}
          onChange={(event) => setStore(event.target.value as StoreFilter)}
        >
          {stores
            .filter(({ id }) => showInstalled || id !== 'external')
            .map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
        </select>
      </div>

      {storage.lookup ? (
        <p className="notice" role="status">
          Buscando tamanhos na Epic: {storage.lookup.done} de {storage.lookup.total}.{' '}
          <button type="button" className="link-button" onClick={storage.stopFinding}>
            Parar
          </button>
        </p>
      ) : (
        missing.length > 0 && storage.info && (
          <p className="notice">
            {missing.length === 1
              ? 'Falta o tamanho de 1 jogo da Epic.'
              : `Faltam os tamanhos de ${missing.length} jogos da Epic.`}{' '}
            {connected ? (
              <button
                type="button"
                className="link-button"
                disabled={actions.action !== null}
                onClick={() => void storage.findSizes(missing.map((game) => game.id))}
              >
                Buscar agora
              </button>
            ) : (
              'Conecte a conta em Contas para buscá-los.'
            )}
          </p>
        )
      )}

      {failed ? (
        <p className="notice error" role="alert">Não foi possível carregar os jogos.</p>
      ) : games === null || (!storage.info && !storage.failed) ? (
        <p className="loading" role="status">Medindo os jogos…</p>
      ) : listed.length === 0 ? (
        <p className="loading">Nenhum jogo neste filtro.</p>
      ) : (
        <ul className="storage-list">
          {listed.map((game) => {
            const size = getSize(game);
            const tooBig =
              !showInstalled && size !== undefined && freeSpace !== null && size > freeSpace;
            return (
              <li key={game.id} onContextMenu={(event) => onMenu(game, event)}>
                <Cover
                  url={game.portrait_url ?? game.cover_url}
                  label=""
                  widths={[120, 240]}
                  sizes="44px"
                />
                <div className="storage-game">
                  <button type="button" onClick={() => onOpen(game)}>
                    {game.title}
                  </button>
                  <span>{describe(game)}</span>
                  <i
                    aria-hidden="true"
                    style={{ width: `${((size ?? 0) / largest) * 100}%` }}
                  />
                </div>
                <div className="storage-size">
                  <strong>{size === undefined ? 'Sem medida' : formatSize(size)}</strong>
                  {tooBig && <span>Não cabe no disco</span>}
                </div>
                <div className="storage-action">{renderAction(game)}</div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
