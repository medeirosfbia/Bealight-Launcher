import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { openDatabase } = require('./database.js');
const { getLibraryStatus, listGames } = require('./database.js');
const {
  launchHeroicGame,
  refreshHeroicInstalls,
  refreshHeroicPlaytime,
  refreshHeroicSideloads,
} = require('./heroic.js');

let home: string;
let database: any;

function writeSideloads(games: object[]) {
  const directory = path.join(
    home,
    '.var/app/com.heroicgameslauncher.hgl/config/heroic/sideload_apps',
  );
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'library.json'), JSON.stringify({ games }));
}

function writeInstalls(games: Record<string, object>) {
  const directory = path.join(
    home,
    '.var/app/com.heroicgameslauncher.hgl/config/heroic/legendaryConfig/legendary',
  );
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, 'installed.json'), JSON.stringify(games));
}

function addGame(appName: string, installed: number, installPath: string | null) {
  database
    .prepare(
      `INSERT INTO games (platform, external_id, title, installed, install_path, created_at, updated_at)
       VALUES ('epic', ?, ?, ?, ?, '', '')`,
    )
    .run(appName, appName, installed, installPath);
}

const read = (appName: string) =>
  database
    .prepare('SELECT installed, installed_by, install_path FROM games WHERE external_id = ?')
    .get(appName);

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'heroic-'));
  database = openDatabase(path.join(home, 'biblioteca.db'));
});
afterEach(() => {
  database.close();
  rmSync(home, { recursive: true, force: true });
});

it.skipIf(process.platform === 'win32')('marks and unmarks Heroic installs without touching the ones made by this app', async () => {
  const folder = path.join(home, 'Game');
  mkdirSync(folder);
  addGame('A', 0, null);
  addGame('B', 1, '/own/B');
  addGame('C', 0, null);
  writeInstalls({
    A: { install_path: folder },
    B: { install_path: folder },
    C: { install_path: path.join(home, 'deleted') },
  });

  expect(await refreshHeroicInstalls(database, home)).toBe(true);
  expect(read('A')).toEqual({ installed: 1, installed_by: 'heroic', install_path: folder });
  expect(read('B')).toEqual({ installed: 1, installed_by: null, install_path: '/own/B' });
  expect(read('C')).toEqual({ installed: 0, installed_by: null, install_path: null });
  expect(await refreshHeroicInstalls(database, home)).toBe(false);

  writeInstalls({});
  expect(await refreshHeroicInstalls(database, home)).toBe(true);
  expect(read('A')).toEqual({ installed: 0, installed_by: null, install_path: null });
});

it.skipIf(process.platform === 'win32')('lists games added by hand to Heroic only while they exist', async () => {
  const executable = path.join(home, 'game.exe');
  writeFileSync(executable, '');
  const game = {
    app_name: 'X',
    title: 'Manual',
    is_installed: true,
    install: { executable },
    art_cover: 'https://example.com/a.png',
    art_square: 'file:///etc/passwd',
  };
  writeSideloads([
    game,
    { ...game, app_name: 'Y', install: { executable: path.join(home, 'missing.exe') } },
  ]);

  expect(await refreshHeroicSideloads(database, home)).toBe(true);
  expect(listGames(database, { store: 'external' })).toMatchObject([
    {
      title: 'Manual',
      installed: 1,
      installed_by: 'heroic',
      install_path: home,
      cover_url: 'https://example.com/a.png',
      portrait_url: null,
    },
  ]);
  expect(await refreshHeroicSideloads(database, home)).toBe(false);

  writeSideloads([]);
  expect(await refreshHeroicSideloads(database, home)).toBe(true);
  expect(listGames(database, {})).toEqual([]);
  expect(getLibraryStatus(database).total).toBe(0);
});

it.skipIf(process.platform === 'win32')('reads the playtime Heroic recorded', async () => {
  const executable = path.join(home, 'game.exe');
  writeFileSync(executable, '');
  writeSideloads([{ app_name: 'X', title: 'Manual', is_installed: true, install: { executable } }]);
  addGame('A', 0, null);
  const times = { totalPlayed: 61, lastPlayed: '2026-01-31T00:44:20.481Z' };
  const store = path.join(home, '.var/app/com.heroicgameslauncher.hgl/config/heroic/store');
  mkdirSync(store, { recursive: true });
  writeFileSync(
    path.join(store, 'timestamp.json'),
    JSON.stringify({ A: times, X: times, B: { totalPlayed: 'x' } }),
  );

  await refreshHeroicSideloads(database, home);
  expect(await refreshHeroicPlaytime(database, home)).toBe(true);
  for (const game of listGames(database, {})) {
    expect(game).toMatchObject({ playtime_minutes: 61, last_played_at: times.lastPlayed });
  }
  // Sem novidade, a biblioteca não precisa ser recarregada.
  expect(await refreshHeroicSideloads(database, home)).toBe(false);
  expect(await refreshHeroicPlaytime(database, home)).toBe(false);
});

it.skipIf(process.platform !== 'linux')('launches through Heroic without its window', async () => {
  const command = path.join(home, 'flatpak');
  writeFileSync(command, `#!/bin/sh\nprintf '%s ' "$@" > "${home}/output"\n`);
  chmodSync(command, 0o755);
  writeInstalls({ A: { install_path: home } });

  const game = { platform: 'epic', external_id: 'A' };
  await launchHeroicGame(game, home, { env: { PATH: home } });
  await vi.waitFor(() =>
    expect(readFileSync(path.join(home, 'output'), 'utf8')).toBe(
      'run com.heroicgameslauncher.hgl --no-gui heroic://launch?appName=A&runner=legendary ',
    ),
  );
  await expect(
    launchHeroicGame({ ...game, external_id: 'B' }, home, { env: { PATH: home } }),
  ).rejects.toThrow('não está mais');
});
