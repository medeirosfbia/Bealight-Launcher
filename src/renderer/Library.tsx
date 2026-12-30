import { useLayoutEffect, useState } from 'react';
import { Cover } from './Cover';
import type { OpenMenu } from './GameMenu';
import { describeSize } from './format';
import { LabelSelect } from './LabelSelect';
import { Icon } from './icons';
import {
  describeStores,
  NO_LABEL,
  storeNames,
  type Collection,
  type Featured,
  type Game,
  type GameCollection,
  type InstallationFilter,
  type Labels,
  type LibraryFilter,
  type LibraryStatus,
  type StorageInfo,
  type StoreFilter,
} from './types';
import type { EpicAccount } from './useEpicAccount';
import type { SteamAccount } from './useSteamAccount';
import type { GameActions } from './useGameActions';

const installationFilters: Array<{ id: InstallationFilter; label: string }> = [
  { id: 'any', label: 'Todos' },
  { id: 'installed', label: 'Instalados' },
  { id: 'not-installed', label: 'Não instalados' },
];

const collectionNames: Record<Collection, string> = {
  games: 'Jogos',
  favorites: 'Favoritos',
  dlc: 'Conteúdos adicionais',
  family: 'Família Steam',
  free: 'Gratuitos',
};

function countGames(total: number, installed: number): string {
  if (total === 0) {
    return 'Nenhum jogo';
  }
  return `${total} ${total === 1 ? 'jogo' : 'jogos'}, ${installed} ${
    installed === 1 ? 'instalado' : 'instalados'
  }`;
}

function formatSync(date: string): string {
  const day = new Date(date);
  const isToday = day.toDateString() === new Date().toDateString();
  return isToday
    ? `hoje, ${day.toLocaleTimeString('pt-BR', { timeStyle: 'short' })}`
    : day.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
}

interface Props {
  status: LibraryStatus | null;
  games: Game[] | null;
  featuredBy: Featured;
  error: string | null;
  filter: LibraryFilter;
  account: EpicAccount;
  steam: SteamAccount;
  actions: GameActions;
  sizes: StorageInfo['sizes'];
  labels: Labels | null;
  onEditCollection: (kind: 'rename' | 'delete', collection: GameCollection) => void;
  onOpenCollections: () => void;
  scrollPosition: number;
  onFilter: (change: Partial<LibraryFilter>) => void;
  onOpen: (game: Game) => void;
  onFavorite: (game: Game) => void;
  onOpenAccounts: () => void;
  onMenu: OpenMenu;
}

export function Library(props: Props) {
  const { status, games, error, filter, account, steam, actions, onFilter } = props;

  const [featuredId, setFeaturedId] = useState<number | null>(null);
  const highlights = status?.featured ?? [];
  const featured = highlights.find((game) => game.id === featuredId) ?? highlights[0];

  // Volta ao ponto em que a pessoa estava antes de abrir um jogo.
  useLayoutEffect(() => {
    window.scrollTo(0, props.scrollPosition);
  }, []);

  const describeStore = (id: StoreFilter): string => {
    if (!status) {
      return '';
    }
    if (id === 'any') {
      return countGames(status.total, status.installed);
    }
    const store = status.stores.find((item) => item.id === id);
    const counts = countGames(store?.total ?? 0, store?.installed ?? 0);
    if (id === 'external') {
      return `${counts}. Adicionados manualmente à Steam ou ao Heroic`;
    }
    const storeAccount = id === 'steam' ? steam : account;
    if (storeAccount.operation === 'sync') {
      return `${counts}. Sincronizando…`;
    }
    if (storeAccount.connected === false) {
      return `${counts}. Conta não conectada`;
    }
    return store?.lastSync
      ? `${counts}. Sincronizada ${formatSync(store.lastSync.started_at)}`
      : `${counts}. Nunca sincronizada`;
  };
  const countStore = (id: StoreFilter) =>
    id === 'any' ? status?.total : status?.stores.find((store) => store.id === id)?.total;
  const storeTabs: Array<[StoreFilter, string]> = [
    ['any', 'Todas'],
    ['epic', storeNames.epic],
    ['steam', storeNames.steam],
  ];
  if (filter.store === 'external' || countStore('external')) {
    storeTabs.push(['external', 'Outros']);
  }
  const collection = props.labels?.collections.find(({ id }) => id === filter.collection);
  const label =
    collection ?? props.labels?.categories.find(({ id }) => id === filter.category) ?? null;
  const canLaunch = (game: Game) => actions.canLaunch(game, account.connected);
  const accounts = [account, steam];
  const connectedAccounts = accounts.filter((item) => item.connected === true);
  const syncing = accounts.some((item) => item.operation === 'sync');

  const sections = (Object.keys(collectionNames) as Collection[])
    .filter(
      (id) =>
        id !== 'games' &&
        (id === 'favorites' || id === filter.section || (status?.collections[id] ?? 0) > 0),
    )
    .map((id) => ({ id, name: collectionNames[id] }));

  const describeEmpty = (): string => {
    if (filter.search) {
      return `Nada encontrado para “${filter.search}”. Confira o nome ou limpe os filtros.`;
    }
    if (filter.collection !== null) {
      return 'Para adicionar, clique com o botão direito em um jogo e escolha “Coleções…”.';
    }
    if (filter.category !== null) {
      return 'Nenhum jogo desta categoria combina com os outros filtros.';
    }
    if (filter.section === 'favorites') {
      return 'Marque a estrela na capa de um jogo para guardá-lo aqui.';
    }
    if (filter.installation !== 'any') {
      return filter.installation === 'installed'
        ? 'Nenhum jogo deste filtro está instalado.'
        : 'Todos os jogos deste filtro estão instalados.';
    }
    if (filter.store === 'any') {
      return connectedAccounts.length > 0
        ? 'Sincronize para trazer seus jogos.'
        : 'Conecte suas contas para trazer seus jogos.';
    }
    if (filter.store === 'external') {
      return 'Os jogos adicionados manualmente à Steam ou ao Heroic aparecem aqui.';
    }
    const name = storeNames[filter.store];
    return (filter.store === 'steam' ? steam : account).connected
      ? `Sincronize a ${name} para trazer seus jogos.`
      : `Conecte sua conta ${name} em Contas para trazer seus jogos.`;
  };

  return (
    <>
      <div className="top-bar">
        <label className="search-field">
          <Icon name="search" />
          <input
            type="search"
            aria-label="Buscar jogos"
            value={filter.search}
            maxLength={120}
            placeholder="Buscar na biblioteca"
            onChange={(event) => onFilter({ search: event.target.value })}
          />
        </label>
        {accounts.every((item) => item.connected === false) ? (
          <button type="button" className="secondary-button" onClick={props.onOpenAccounts}>
            Conectar contas
          </button>
        ) : (
          <button
            type="button"
            className="secondary-button"
            disabled={
              connectedAccounts.length === 0 || accounts.some((item) => item.operation !== null)
            }
            onClick={() => connectedAccounts.forEach((item) => void item.synchronize())}
          >
            <Icon name="sync" />
            {syncing ? 'Sincronizando…' : 'Sincronizar'}
          </button>
        )}
      </div>

      {label && (
        <header className="label-header">
          <button type="button" className="link-button" onClick={props.onOpenCollections}>
            Coleções
          </button>
          <h2>{label.name}</h2>
          <div>
            <button
              type="button"
              className="secondary-button"
              onClick={() => onFilter(NO_LABEL)}
            >
              Ver todos os jogos
            </button>
            {collection && (
              <>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => props.onEditCollection('rename', collection)}
                >
                  Renomear
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => props.onEditCollection('delete', collection)}
                >
                  Excluir
                </button>
              </>
            )}
          </div>
        </header>
      )}

      {featured && !filter.search && !label && (
        <section
          className="featured"
          aria-label="Destaque"
          onContextMenu={(event) => props.onMenu(featured, event)}
        >
          <Cover
            key={featured.id}
            className="featured-art"
            url={featured.cover_url}
            label=""
            widths={[960, 1280, 1920]}
            sizes="100vw"
          />
          <div className="featured-info">
            <p>
              {props.featuredBy === 'favorites'
                ? 'Favorito'
                : featured.last_launched_at
                  ? 'Jogado recentemente'
                  : 'Pronto para jogar'}
            </p>
            <h2>{featured.title}</h2>
            <div className="featured-actions">
              {featured.installed === 1 && (
                <button
                  type="button"
                  className="primary-button"
                  disabled={!canLaunch(featured)}
                  onClick={() => void actions.launch(featured)}
                >
                  <Icon name="play" />
                  {actions.getRunState(featured.id) === 'running'
                    ? 'Em execução'
                    : actions.getRunState(featured.id) === 'starting' ||
                        actions.target?.id === featured.id
                      ? 'Abrindo…'
                      : 'Jogar'}
                </button>
              )}
              <button
                type="button"
                className="secondary-button"
                onClick={() => props.onOpen(featured)}
              >
                Ver detalhes
              </button>
            </div>
          </div>
          {highlights.length > 1 && (
            <div className="featured-list" role="group" aria-label="Jogos em destaque">
              {highlights.map((game) => (
                <button
                  key={game.id}
                  type="button"
                  aria-label={game.title}
                  title={game.title}
                  aria-pressed={game.id === featured.id}
                  onClick={() => setFeaturedId(game.id)}
                  onContextMenu={(event) => props.onMenu(game, event)}
                >
                  <Cover
                    url={game.portrait_url ?? game.cover_url}
                    label={game.title}
                    widths={[120, 240]}
                    sizes="64px"
                  />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="library-body">
        <div className="library-filters">
          <div className="store-tabs" role="group" aria-label="Filtrar por loja">
            {storeTabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter.store === id}
                onClick={() => onFilter({ store: id })}
              >
                {label}
                <span>{countStore(id) ?? ''}</span>
              </button>
            ))}
          </div>
          <div className="filter-group" role="group" aria-label="Filtrar por instalação">
            {installationFilters.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter.installation === id}
                onClick={() => onFilter({ installation: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <LabelSelect
            labels={props.labels}
            value={filter}
            section={filter.section}
            sections={sections}
            onChange={onFilter}
          />
        </div>
        <p className="store-summary">
          {label && games
            ? `${countGames(
                games.length,
                games.filter((game) => game.installed === 1).length,
              )} neste filtro`
            : describeStore(filter.store)}
        </p>

        {error && <p className="notice error" role="alert">{error}</p>}

        {games === null ? (
          !error && <p className="loading" role="status">Carregando jogos…</p>
        ) : games.length > 0 ? (
          <ul className="game-grid">
            {games.map((game) => {
              const running = game.copies.some((copy) => actions.getRunState(copy.id) !== null);
              const installed = game.installed === 1;
              const size = describeSize(installed, props.sizes[game.id]);
              return (
                <li key={game.id} onContextMenu={(event) => props.onMenu(game, event)}>
                  <button type="button" className="game-card" onClick={() => props.onOpen(game)}>
                    <span className="game-cover">
                      <Cover
                        url={game.portrait_url ?? game.cover_url}
                        label={game.title}
                        widths={[200, 300, 400, 600]}
                        sizes="220px"
                      />
                      {size && <span className="cover-size">{size}</span>}
                    </span>
                    <span className="game-name">{game.title}</span>
                    <span className={installed ? 'game-meta installed-mark' : 'game-meta'}>
                      {running ? 'Jogando' : installed ? 'Instalado' : describeStores(game)}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="cover-button favorite-button"
                    aria-pressed={game.favorite === 1}
                    aria-label={`Favoritar ${game.title}`}
                    title={
                      game.favorite === 1 ? 'Remover dos favoritos' : 'Adicionar aos favoritos'
                    }
                    onClick={() => props.onFavorite(game)}
                  >
                    <Icon name="star" />
                  </button>
                  {installed && canLaunch(game) && (
                    <button
                      type="button"
                      className="cover-button play-button"
                      aria-label={`Jogar ${game.title}`}
                      title="Jogar"
                      onClick={() => void actions.launch(game)}
                    >
                      <Icon name="play" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="empty-library">
            <h3>Nada por aqui</h3>
            <p>{describeEmpty()}</p>
          </div>
        )}
      </div>
    </>
  );
}
