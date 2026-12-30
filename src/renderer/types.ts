import type { EpicGameDetailsData, EpicGameSize } from './EpicGameDetails';
import type { SavesChoice, SavesConflict, SavesResult, SavesStatus } from './CloudSaves';
import type { GameRun } from './GameNotice';
import type { InstallChoice, InstallOptions, WineSettings } from './InstallDialog';
import type { UninstallChoice, UninstallOptions } from './UninstallDialog';

export type StoreId = 'epic' | 'steam';
// 'external' reúne os jogos de fora das lojas, adicionados manualmente.
export type StoreFilter = 'any' | StoreId | 'external';
export type InstallationFilter = 'any' | 'installed' | 'not-installed';
// O que a faixa de destaque da biblioteca mostra.
export type Featured = 'recent' | 'installed' | 'favorites' | 'off';
export type Collection = 'games' | 'favorites' | 'dlc' | 'family' | 'free';

export type Page =
  | { name: 'library' }
  | { name: 'game' }
  | { name: 'store'; store: StoreId }
  | { name: 'suggestions' }
  | { name: 'collections' }
  | { name: 'storage' }
  | { name: 'accounts' }
  | { name: 'settings' };

export const storeNames: Record<StoreId, string> = {
  epic: 'Epic Games',
  steam: 'Steam',
};

export function getStoreName(platform: string): string {
  if (platform === 'external') {
    return 'Adicionado manualmente';
  }
  return storeNames[platform.toLowerCase() as StoreId] ?? platform;
}

export function isSteam(game: { platform: string }): boolean {
  return game.platform.toLowerCase() === 'steam';
}

// Lojas em que a pessoa tem o jogo.
export function describeStores(game: Game): string {
  const names = [...new Set(game.copies.map((copy) => getStoreName(copy.platform)))];
  return new Intl.ListFormat('pt-BR').format(names);
}

// Inclui os jogos de fora da loja que a pessoa adicionou à Steam.
export function opensInSteam(game: Game): boolean {
  return isSteam(game) || game.installed_by === 'steam';
}

// Nome do outro programa que instalou o jogo e por onde ele abre. A Steam tem fluxo próprio.
export function getInstaller(game: Game): string | null {
  if (game.installed_by === 'heroic') {
    return 'Heroic';
  }
  return game.installed_by === 'epic' ? 'programa da Epic' : null;
}

interface SyncRun {
  started_at: string;
  status: string;
}

export interface LibraryStatus {
  total: number;
  installed: number;
  featured: Game[];
  stores: Array<{ id: StoreId | 'external'; total: number; installed: number; lastSync: SyncRun | null }>;
  collections: Record<Exclude<Collection, 'games'>, number>;
}

// Uma categoria automática ou uma coleção da pessoa; no máximo uma por vez.
export interface LabelFilter {
  category: string | null;
  collection: number | null;
}

export const NO_LABEL: LabelFilter = { category: null, collection: null };

export interface GameCollection {
  id: number;
  name: string;
  count: number;
  covers: string[];
}

export interface Category {
  id: string;
  name: string;
  group: 'genre' | 'players' | 'history';
  count: number;
  covers: string[];
}

export interface Labels {
  collections: GameCollection[];
  categories: Category[];
  // A classificação dos jogos novos ainda está em andamento.
  updating: boolean;
}

export interface LibraryFilter extends LabelFilter {
  section: Collection;
  store: StoreFilter;
  installation: InstallationFilter;
  search: string;
}

export interface Game {
  id: number;
  platform: string;
  external_id: string;
  title: string;
  developer: string | null;
  description: string | null;
  cover_url: string | null;
  portrait_url: string | null;
  is_dlc: number;
  installed: number | null;
  install_path: string | null;
  // Preenchido quando outro programa instalou o jogo.
  installed_by: 'heroic' | 'epic' | 'steam' | null;
  playtime_minutes: number | null;
  last_played_at?: string | null;
  favorite: number;
  // Fora de "O que jogar".
  skip_suggestion: number;
  // Onde a pessoa parou, e quando ela anotou.
  note: string | null;
  noted_at: string | null;
  // Última vez que o jogo foi aberto por este app.
  last_launched_at: string | null;
  access_types: string | null;
  categories: string[];
  collections: number[];
  // Todas as cópias do jogo nas lojas, incluindo esta.
  copies: GameCopy[];
}

export type GameCopy = Omit<Game, 'copies'>;

export interface EpicSyncResult {
  added: number;
  updated: number;
  total: number;
}

export interface SteamSyncResult extends EpicSyncResult {
  warning: string | null;
}

export interface SteamConnection {
  connected: boolean;
  localAccount: { steamId: string; name: string | null } | null;
}

export type SteamAction = 'play' | 'install' | 'uninstall';

interface EpicConnectionStatus {
  connected: boolean;
  loginInProgress: boolean;
  loginError: string | null;
  lastSync: SyncRun | null;
}

export interface OwnedCopy {
  id: number;
  platform: StoreId;
  title: string;
  sameTitle: boolean;
  family: boolean;
}

// O que a pessoa já tem do que a loja mostra; cada item de "games" traz as cópias de um jogo.
export interface Ownership {
  kind: 'product' | 'bundle' | 'cart';
  total: number;
  games: OwnedCopy[][];
}

export interface StoreState {
  storeId: StoreId;
  host: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: string | null;
  ownership: Ownership | null;
}

export interface Disk {
  path: string;
  free: number;
  total: number;
  games: number;
}

// Tamanhos em bytes; cada campo só existe quando é conhecido.
export interface GameSize {
  // O que o jogo instalado ocupa e, à parte, o que o Proton guarda por causa dele.
  installed?: number;
  extra?: number;
  // O que a loja informa para instalar.
  download?: number;
  disk?: number;
}

export interface StorageInfo {
  disks: Disk[];
  sizes: Record<number, GameSize | undefined>;
}

export type StoreAction = 'back' | 'forward' | 'reload' | 'home' | 'browser';

declare global {
  interface Window {
    biblioteca?: {
      usesWine: boolean;
      getStatus: (featured: Featured) => Promise<LibraryStatus>;
      listGames: (filter: Partial<LibraryFilter>) => Promise<Game[]>;
      setFavorite: (gameId: number, favorite: boolean) => Promise<void>;
      listLabels: () => Promise<Labels>;
      createCollection: (name: string) => Promise<number>;
      renameCollection: (id: number, name: string) => Promise<void>;
      deleteCollection: (id: number) => Promise<void>;
      setInCollection: (id: number, gameId: number, included: boolean) => Promise<void>;
      setSkipSuggestion: (gameId: number, skip: boolean) => Promise<void>;
      setNote: (gameId: number, note: string) => Promise<Pick<Game, 'note' | 'noted_at'>>;
      getStorage: () => Promise<StorageInfo>;
      openGameFolder: (gameId: number) => Promise<void>;
      getVersion: () => Promise<string>;
      showStore: (
        storeId: StoreId,
        bounds: { x: number; y: number; width: number; height: number },
      ) => Promise<void>;
      hideStore: () => Promise<void>;
      navigateStore: (storeId: StoreId, action: StoreAction) => Promise<void>;
      onStoreState: (listener: (state: StoreState) => void) => () => void;
      openExternalLink: (linkId: 'legendary-source' | 'steam-api-key') => Promise<void>;
      onLibraryChange: (listener: () => void) => () => void;
      getSteamStatus: () => Promise<SteamConnection>;
      connectSteam: (account: { key: string; steamId: string }) => Promise<SteamSyncResult>;
      syncSteamLibrary: () => Promise<SteamSyncResult>;
      disconnectSteam: () => Promise<void>;
      openSteamGame: (gameId: number, action: SteamAction) => Promise<void>;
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
      launchWithInstaller: (gameId: number) => Promise<void>;
      launchEpicGame: (
        gameId: number,
        options?: { skipSaves: boolean },
      ) => Promise<{ cancelled: boolean; conflict?: SavesConflict }>;
      getEpicSaves: (gameId: number) => Promise<SavesStatus>;
      syncEpicSaves: (gameId: number, choice?: SavesChoice) => Promise<SavesResult>;
      setEpicSavesAuto: (gameId: number, auto: boolean) => Promise<void>;
      openEpicSaveBackups: (gameId: number) => Promise<void>;
      onEpicSavesChange: (listener: (gameId: number) => void) => () => void;
      onEpicSavesMessage: (
        listener: (message: { type: 'success' | 'error'; text: string }) => void,
      ) => () => void;
      cancelEpicGameOperation: () => Promise<void>;
      onEpicGameProgress: (
        listener: (progress: { gameId: number; percent: number }) => void,
      ) => () => void;
    };
  }
}
