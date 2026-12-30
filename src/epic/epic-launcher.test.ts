import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { openDatabase } = require('../database.js');
const { markEpicInstalls } = require('../external-games.js');
const {
  getManifestDirectory,
  launchWithEpicLauncher,
  refreshEpicLauncherInstalls,
} = require('./epic-launcher.js');

let root: string;
let manifests: string;
let folder: string;
let database: any;

function addGame(appName: string, installPath: string | null = null) {
  database
    .prepare(
      `INSERT INTO games (platform, external_id, title, installed, install_path, created_at, updated_at)
       VALUES ('epic', ?, ?, ?, ?, '', '')`,
    )
    .run(appName, appName, installPath ? 1 : 0, installPath);
}

function writeManifest(appName: string, extra: object = {}) {
  writeFileSync(
    path.join(manifests, `${appName}.item`),
    JSON.stringify({
      FormatVersion: 0,
      bIsIncompleteInstall: false,
      AppName: appName,
      InstallLocation: folder,
      CatalogNamespace: 'espaco',
      CatalogItemId: 'item',
      ...extra,
    }),
  );
}

const read = (appName: string) =>
  database
    .prepare('SELECT installed, installed_by, install_path FROM games WHERE external_id = ?')
    .get(appName);
const missing = { installed: 0, installed_by: null, install_path: null };

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'epic-launcher-'));
  manifests = path.join(root, 'Manifests');
  folder = path.join(root, 'Jogo');
  mkdirSync(manifests);
  mkdirSync(folder);
  database = openDatabase(path.join(root, 'biblioteca.db'));
});
afterEach(() => {
  database.close();
  rmSync(root, { recursive: true, force: true });
});

it('só procura o programa da Epic no Windows', () => {
  expect(getManifestDirectory({ ProgramData: 'D:\\Dados' }, 'win32')).toBe(
    'D:\\Dados\\Epic\\EpicGamesLauncher\\Data\\Manifests',
  );
  expect(getManifestDirectory({}, 'linux')).toBeNull();
});

it('marca e desmarca o que o programa da Epic instalou', async () => {
  for (const name of ['A', 'Baixando', 'Apagado', 'Estragado']) {
    addGame(name);
  }
  addGame('Nosso', '/nosso');
  writeManifest('A');
  writeManifest('Nosso');
  writeManifest('Baixando', { bIsIncompleteInstall: true });
  writeManifest('Apagado', { InstallLocation: path.join(root, 'nada') });
  writeFileSync(path.join(manifests, 'Estragado.item'), '{"AppName":');

  expect(await refreshEpicLauncherInstalls(database, manifests)).toBe(true);
  const installed = { installed: 1, installed_by: 'epic', install_path: folder };
  expect(read('A')).toEqual(installed);
  expect(read('Nosso')).toEqual({ installed: 1, installed_by: null, install_path: '/nosso' });
  for (const name of ['Baixando', 'Apagado', 'Estragado']) {
    expect(read(name), name).toEqual(missing);
  }
  expect(await refreshEpicLauncherInstalls(database, manifests)).toBe(false);

  // O Heroic não desmarca o que é do programa da Epic.
  expect(markEpicInstalls(database, 'heroic', new Map())).toBe(false);
  expect(read('A')).toEqual(installed);

  // Sem a pasta, o programa da Epic foi removido.
  rmSync(manifests, { recursive: true });
  expect(await refreshEpicLauncherInstalls(database, manifests)).toBe(true);
  expect(read('A')).toEqual(missing);
});

it('abre pelo endereço dos atalhos da Epic', async () => {
  const openLink = vi.fn(async (_link: string) => {});
  const launch = (appName: string) =>
    launchWithEpicLauncher({ external_id: appName }, { openLink, directory: manifests });
  writeManifest('A');
  writeManifest('B&action=x', { CatalogNamespace: undefined });

  await launch('A');
  await launch('B&action=x');
  expect(openLink.mock.calls.flat()).toEqual([
    'com.epicgames.launcher://apps/espaco%3Aitem%3AA?action=launch&silent=true',
    'com.epicgames.launcher://apps/B%26action%3Dx?action=launch&silent=true',
  ]);
  await expect(launch('C')).rejects.toThrow('não está mais');
  openLink.mockRejectedValueOnce(new Error('sem programa'));
  await expect(launch('A')).rejects.toThrow('Confira se ele está instalado');
});
