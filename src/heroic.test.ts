import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { openDatabase } = require('./database.js');
const { launchHeroicGame, refreshHeroicInstalls } = require('./heroic.js');

let home: string;
let database: any;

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

it('marks and unmarks Heroic installs without touching the ones made by this app', async () => {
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

it.skipIf(process.platform !== 'linux')('launches through Heroic without its window', async () => {
  const command = path.join(home, 'flatpak');
  writeFileSync(command, `#!/bin/sh\nprintf '%s ' "$@" > "${home}/output"\n`);
  chmodSync(command, 0o755);
  writeInstalls({ A: { install_path: home } });

  await launchHeroicGame('A', home, { PATH: home });
  await vi.waitFor(() =>
    expect(readFileSync(path.join(home, 'output'), 'utf8')).toBe(
      'run com.heroicgameslauncher.hgl --no-gui heroic://launch?appName=A&runner=legendary ',
    ),
  );
  await expect(launchHeroicGame('B', home, { PATH: home })).rejects.toThrow('não está mais');
});
