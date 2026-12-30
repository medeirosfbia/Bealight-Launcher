import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../database.js');
const {
  assertDirectoryPath,
  getDiskSpace,
  getInstallOptions,
  getLaunchCommand,
  saveGameSettings,
  saveInstallDirectory,
} = require('./install-options.js');

const game = { id: 1, external_id: 'app', title: 'Game: The/Sequel™' };
const originalPath = process.env.PATH;
let home: string;
let database: ReturnType<typeof openDatabase>;

function addExecutable(file: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '');
  chmodSync(file, 0o755);
}

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'biblioteca-install-'));
  database = openDatabase(path.join(home, 'biblioteca.db'));
  database
    .prepare(
      `INSERT INTO games (id, platform, external_id, title, created_at, updated_at)
       VALUES (1, 'epic', 'app', 'Game', '', '')`,
    )
    .run();
  addExecutable(path.join(home, '.local/share/Steam/steamapps/common/Proton 9.0/proton'));
  addExecutable(path.join(home, '.local/share/Steam/steamapps/common/Proton 11.0/proton'));
  addExecutable(path.join(home, 'bin/umu-run'));
  process.env.PATH = path.join(home, 'bin');
});

afterEach(() => {
  process.env.PATH = originalPath;
  database.close();
  rmSync(home, { recursive: true, force: true });
});

describe.skipIf(process.platform === 'win32')('Epic install options', () => {
  it('suggests safe defaults and the newest installed Proton', async () => {
    const options = await getInstallOptions(database, home, game);
    expect(options).toMatchObject({
      installDirectory: path.join(home, 'Games'),
      winePrefix: path.join(home, 'Games/Prefixes/Game TheSequel'),
      protonPath: path.join(home, '.local/share/Steam/steamapps/common/Proton 11.0'),
      umuAvailable: true,
    });
    const geProton = path.join(home, '.config/heroic/tools/proton/GE-Proton-latest');
    addExecutable(path.join(geProton, 'proton'));
    await expect(getInstallOptions(database, home, game)).resolves.toMatchObject({
      protonPath: geProton,
    });
  });

  it('launches with the saved choices', async () => {
    const winePrefix = path.join(home, 'prefix');
    const protonPath = path.join(home, '.local/share/Steam/steamapps/common/Proton 9.0');
    await saveGameSettings(database, home, game, { winePrefix, protonPath });
    saveInstallDirectory(database, '/mnt/games');
    await expect(getInstallOptions(database, home, game)).resolves.toMatchObject({
      installDirectory: '/mnt/games',
      winePrefix,
      protonPath,
    });
    await expect(getLaunchCommand(database, home, game, 'linux')).resolves.toEqual({
      args: ['launch', 'app', '--json', '--no-wine', '--wrapper', 'umu-run'],
      env: { WINEPREFIX: winePrefix, PROTONPATH: protonPath, GAMEID: 'umu-default', STORE: 'egs' },
    });
  });

  it('identifies the game for umu fixes when the list knows it', async () => {
    const list = path.join(
      home,
      '.local/share/Steam/compatibilitytools.d/GE-Proton10/protonfixes/umu-database.csv',
    );
    addExecutable(path.join(list, '../../proton'));
    addExecutable(list);
    writeFileSync(
      list,
      'TITLE,STORE,CODENAME,UMU_ID\nOther,gog,App,umu-1\n"Game, The",egs,App,umu-42,g,,\n',
    );
    const launch = await getLaunchCommand(database, home, game, 'linux');
    expect(launch.env.GAMEID).toBe('umu-42');
    const unknown = { ...game, external_id: 'unknown' };
    expect((await getLaunchCommand(database, home, unknown, 'linux')).env.GAMEID).toBe(
      'umu-default',
    );
  });

  it('rejects relative folders and unknown Proton paths', async () => {
    expect(() => assertDirectoryPath('--force')).toThrow('inválida');
    await expect(
      saveGameSettings(database, home, game, { winePrefix: home, protonPath: '/tmp/evil' }),
    ).rejects.toThrow('não está instalada');
  });

  it('explains that umu is missing and measures folders that do not exist yet', async () => {
    process.env.PATH = '';
    await expect(getLaunchCommand(database, home, game, 'linux')).rejects.toThrow('umu-run');
    const disk = await getDiskSpace(path.join(home, 'not/created'));
    expect(disk.free).toBeGreaterThan(0);
    expect(disk.total).toBeGreaterThanOrEqual(disk.free);
  });
});
