import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/hanken-grotesk/wght.css';
import { AccountsPage } from './AccountsPage';
import { SavesConflictDialog } from './CloudSaves';
import { CollectionDialog, type CollectionDialogTarget } from './CollectionDialog';
import { CollectionsPage } from './CollectionsPage';
import { GameDialogs, type GameDialog } from './GameDialogs';
import { GameMenu, type MenuTarget, type OpenMenu } from './GameMenu';
import { GameNotice } from './GameNotice';
import { GamePage } from './GamePage';
import { Library } from './Library';
import { SettingsPage } from './SettingsPage';
import { Sidebar } from './Sidebar';
import { StoragePage } from './StoragePage';
import { StorePage } from './StorePage';
import { Toasts, useToasts } from './Toasts';
import {
  NO_LABEL,
  type Featured,
  type Game,
  type LabelFilter,
  type LibraryFilter,
  type LibraryStatus,
  type Page,
} from './types';
import { useLabels } from './useLabels';
import { useEpicAccount } from './useEpicAccount';
import { useGameActions } from './useGameActions';
import { useSteamAccount } from './useSteamAccount';
import { useStorage } from './useStorage';
import { SuggestionsPage } from './SuggestionsPage';
import { useSuggestions } from './useSuggestions';
import { useStoredChoice } from './useStoredChoice';
import { useTheme } from './useTheme';
import './index.css';

const originLabels = {
  library: 'Biblioteca',
  storage: 'Armazenamento',
  suggestions: 'O que jogar',
};

function App() {
  const [theme, setTheme] = useTheme();
  const [featured, setFeatured] = useStoredChoice<Featured>(
    'oneshelf.featured',
    ['installed', 'recent', 'favorites', 'off'],
    'installed',
  );
  const { toasts, notify, dismiss } = useToasts();
  const [page, setPage] = useState<Page>({ name: 'library' });
  const [filter, setFilter] = useState<LibraryFilter>({
    section: 'games',
    store: 'any',
    installation: 'any',
    search: '',
    ...NO_LABEL,
  });
  const [status, setStatus] = useState<LibraryStatus | null>(null);
  const [games, setGames] = useState<Game[] | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [collectionDialog, setCollectionDialog] = useState<CollectionDialogTarget | null>(null);
  const [dialog, setDialog] = useState<GameDialog | null>(null);
  // A página do jogo volta para onde a pessoa estava.
  const [origin, setOrigin] = useState<'library' | 'storage' | 'suggestions'>('library');
  const libraryScroll = useRef(0);
  const storage = useStorage(refresh, notify);

  const labels = useLabels(refresh);
  const suggestions = useSuggestions(page.name === 'suggestions', refresh);

  const reloadLibrary = () => setRefresh((current) => current + 1);
  const changeGame = (gameId: number, change: Partial<Game>) =>
    setSelectedGame(
      (game) =>
        game && {
          ...game,
          ...(game.id === gameId ? change : {}),
          copies: game.copies.map((copy) =>
            copy.id === gameId ? { ...copy, ...change } : copy,
          ),
        },
    );

  const account = useEpicAccount(page.name, notify, reloadLibrary);
  const steam = useSteamAccount(notify, reloadLibrary);
  const actions = useGameActions({
    notify,
    viewedGameId: page.name === 'game' ? selectedGame?.id ?? null : null,
    onGameChange: changeGame,
    onLibraryChange: reloadLibrary,
  });

  useEffect(() => {
    if (!window.biblioteca) {
      setLibraryError(
        'O banco local só está disponível quando o aplicativo é executado no Electron.',
      );
      return;
    }
    let active = true;
    void Promise.all([window.biblioteca.listGames(filter), window.biblioteca.getStatus(featured)])
      .then(([list, summary]) => {
        if (active) {
          setGames(list);
          setStatus(summary);
          setLibraryError(null);
        }
      })
      .catch((error: unknown) => {
        console.error('Não foi possível carregar os jogos.', error);
        if (active) {
          setLibraryError('Não foi possível carregar sua biblioteca.');
        }
      });
    return () => {
      active = false;
    };
  }, [filter, featured, refresh]);

  // O que muda fora da página do jogo, como outro programa instalar, vale também para ela.
  const reloadAll = () => {
    reloadLibrary();
    void window.biblioteca
      ?.listGames({})
      .then((list) =>
        setSelectedGame((game) => {
          const updated = list.find((item) => item.copies.some(({ id }) => id === game?.id));
          const copy = updated?.copies.find(({ id }) => id === game?.id);
          return updated && copy ? { ...copy, copies: updated.copies } : game;
        }),
      )
      .catch((error: unknown) => {
        console.error('Não foi possível atualizar o jogo aberto.', error);
      });
  };

  useEffect(() => window.biblioteca?.onLibraryChange(reloadAll), []);

  const navigate = (next: Page) => {
    if (page.name === 'library') {
      libraryScroll.current = window.scrollY;
    }
    setPage(next);
    if (next.name !== 'library') {
      window.scrollTo(0, 0);
    }
  };

  const openLabel = (label: Partial<LabelFilter>) => {
    // Começa com todos os jogos dela, sem os filtros que estavam na biblioteca.
    setFilter({
      section: 'games',
      store: 'any',
      installation: 'any',
      search: '',
      ...NO_LABEL,
      ...label,
    });
    libraryScroll.current = 0;
    setPage({ name: 'library' });
    window.scrollTo(0, 0);
  };

  const openGame = (game: Game) => {
    setSelectedGame(game);
    setOrigin(page.name === 'storage' || page.name === 'suggestions' ? page.name : 'library');
    navigate({ name: 'game' });
  };

  const openGameById = (gameId: number) => {
    void window.biblioteca
      ?.listGames({})
      .then((list) => {
        const game = list.find((item) => item.copies.some(({ id }) => id === gameId));
        if (game) {
          openGame(game);
        }
      })
      .catch((error: unknown) => {
        console.error('Não foi possível abrir o jogo.', error);
        notify('error', 'Não foi possível abrir o jogo.');
      });
  };

  const openMenu: OpenMenu = (game, event) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ game, x: event.clientX, y: event.clientY });
  };

  // A marca é do jogo, então muda em todas as cópias que estão na tela.
  const changeMark = (
    game: Game,
    change: Partial<Pick<Game, 'favorite' | 'skip_suggestion'>>,
    save: () => Promise<void> | undefined,
    failure: string,
  ) => {
    void save()
      ?.then(() => {
        game.copies.forEach(({ id }) => changeGame(id, change));
        reloadLibrary();
      })
      .catch((error: unknown) => {
        console.error(failure, error);
        notify('error', failure);
      });
  };

  const toggleFavorite = (game: Game) => {
    const favorite = game.favorite !== 1;
    changeMark(
      game,
      { favorite: favorite ? 1 : 0 },
      () => window.biblioteca?.setFavorite(game.id, favorite),
      'Não foi possível alterar os favoritos.',
    );
  };

  const toggleSkipSuggestion = (game: Game) => {
    const skip = game.skip_suggestion !== 1;
    changeMark(
      game,
      { skip_suggestion: skip ? 1 : 0 },
      () => window.biblioteca?.setSkipSuggestion(game.id, skip),
      'Não foi possível alterar as sugestões.',
    );
    if (skip) {
      notify('success', `${game.title} não será mais sugerido. Dá para desfazer na página do jogo.`);
    }
  };

  const saveNote = async (game: Game, text: string) => {
    try {
      const saved = await window.biblioteca!.setNote(game.id, text);
      game.copies.forEach(({ id }) => changeGame(id, saved));
      reloadLibrary();
      return true;
    } catch (error) {
      console.error('Não foi possível guardar a nota.', error);
      notify('error', 'Não foi possível guardar a nota.');
      return false;
    }
  };

  const disk = storage.info?.disks[0] ?? null;
  const sizes = storage.info?.sizes ?? {};

  return (
    <div className="shell">
      <Sidebar
        page={page}
        actions={actions}
        disk={disk}
        onNavigate={(next) => {
          if (next.name === 'library') {
            setFilter((current) =>
              current.category === null && current.collection === null
                ? current
                : { ...current, ...NO_LABEL },
            );
          }
          navigate(next);
        }}
      />
      <main className={`content ${page.name}`}>
        {page.name === 'library' && (
          <Library
            status={status}
            games={games}
            featuredBy={featured}
            error={libraryError}
            filter={filter}
            account={account}
            steam={steam}
            actions={actions}
            sizes={sizes}
            labels={labels}
            onEditCollection={(kind, collection) => setCollectionDialog({ kind, collection })}
            onOpenCollections={() => navigate({ name: 'collections' })}
            scrollPosition={libraryScroll.current}
            onFilter={(change) => setFilter((current) => ({ ...current, ...change }))}
            onOpen={openGame}
            onFavorite={toggleFavorite}
            onOpenAccounts={() => navigate({ name: 'accounts' })}
            onMenu={openMenu}
          />
        )}
        {page.name === 'game' && selectedGame && (
          <GamePage
            game={selectedGame}
            connected={account.connected}
            actions={actions}
            onCopy={(copy) => setSelectedGame({ ...copy, copies: selectedGame.copies })}
            size={sizes[selectedGame.id]}
            freeSpace={disk?.free ?? null}
            backLabel={originLabels[origin]}
            onBack={() => navigate({ name: origin })}
            onFavorite={toggleFavorite}
            labels={labels}
            onSkipSuggestion={toggleSkipSuggestion}
            onNote={saveNote}
            notify={notify}
            onCollections={(game) => setCollectionDialog({ kind: 'game', game })}
            onLabel={openLabel}
            onOpenAccounts={() => navigate({ name: 'accounts' })}
            onDialog={setDialog}
          />
        )}
        {page.name === 'suggestions' && (
          <SuggestionsPage
            suggestions={suggestions}
            labels={labels}
            sizes={sizes}
            freeSpace={disk?.free ?? null}
            connected={account.connected}
            actions={actions}
            onOpen={openGame}
            onSkip={toggleSkipSuggestion}
            onDialog={setDialog}
            onMenu={openMenu}
          />
        )}
        {page.name === 'collections' && (
          <CollectionsPage
            labels={labels}
            onOpen={openLabel}
            onCreate={() => setCollectionDialog({ kind: 'create' })}
          />
        )}
        {page.name === 'storage' && (
          <StoragePage
            storage={storage}
            refresh={refresh}
            notify={notify}
            connected={account.connected}
            actions={actions}
            onOpen={openGame}
            onDialog={setDialog}
            onMenu={openMenu}
          />
        )}
        {page.name === 'store' && (
          <StorePage key={page.store} store={page.store} onOpenGame={openGameById} />
        )}
        {page.name === 'accounts' && <AccountsPage account={account} steam={steam} />}
        {page.name === 'settings' && (
          <SettingsPage
            theme={theme}
            featured={featured}
            notify={notify}
            onTheme={setTheme}
            onFeatured={setFeatured}
          />
        )}
        <div className="feedback">
          {actions.notice && (
            <GameNotice
              run={actions.notice}
              onStop={() => {
                actions.stop(actions.notice!.gameId);
                actions.closeNotice();
              }}
              onOpenLog={() => actions.openLog(actions.notice!.gameId)}
              onClose={actions.closeNotice}
            />
          )}
          <Toasts toasts={toasts} onDismiss={dismiss} />
        </div>
      </main>
      {menu && (
        <GameMenu
          target={menu}
          connected={account.connected}
          actions={actions}
          sizes={sizes}
          onOpen={openGame}
          onFavorite={toggleFavorite}
          onSkipSuggestion={toggleSkipSuggestion}
          onCollections={(game) => setCollectionDialog({ kind: 'game', game })}
          onDialog={setDialog}
          onClose={() => setMenu(null)}
        />
      )}
      {collectionDialog && (
        <CollectionDialog
          target={collectionDialog}
          labels={labels}
          onChange={reloadAll}
          onDeleted={(id) => {
            if (filter.collection === id) {
              setFilter((current) => ({ ...current, ...NO_LABEL }));
              navigate({ name: 'collections' });
            }
          }}
          onClose={() => setCollectionDialog(null)}
        />
      )}
      {actions.savesConflict && (
        <SavesConflictDialog
          key={`${actions.savesConflict.game.id}-${actions.savesConflict.conflict.local.id}`}
          game={actions.savesConflict.game}
          conflict={actions.savesConflict.conflict}
          onPlayAnyway={
            actions.savesConflict.launching
              ? () => {
                  const { game } = actions.savesConflict!;
                  actions.closeSavesConflict();
                  void actions.launch(game, true);
                }
              : null
          }
          onChoose={(choice) => void actions.resolveSaves(choice)}
          onClose={actions.closeSavesConflict}
        />
      )}
      {dialog && (
        <GameDialogs dialog={dialog} actions={actions} onClose={() => setDialog(null)} />
      )}
    </div>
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
