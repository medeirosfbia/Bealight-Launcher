import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { openDatabase } = require('./database.js');
const { GameMonitor } = require('./epic/game-monitor.js');
const { getInstallOptions, getLaunchCommand, saveGameSettings } = require('./epic/install-options.js');
const { launchEpicGame } = require('./epic/launch.js');
const { filterProcessesIn } = require('./epic/processes.js');
const { LegendarySession, getSilentBrowser } = require('./epic/session.js');
const { getUninstallOptions } = require('./epic/uninstall.js');
const { isGameDirectory } = require('./storage.js');
const { getSteamDirectories, parseSteamPath } = require('./steam/local.js');

const onWindows = process.platform === 'win32';
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'bealight-windows-'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

it('acha a Steam pelo registro ou na pasta padrão', () => {
  const output = [
    '',
    'HKEY_CURRENT_USER\\Software\\Valve\\Steam',
    '    SteamPath    REG_SZ    d:/meus jogos/steam',
    '',
  ].join('\r\n');
  expect(parseSteamPath(output)).toBe('d:\\meus jogos\\steam');
  expect(parseSteamPath('ERRO: não encontrado')).toBeNull();
  expect(getSteamDirectories('C:\\Users\\bea', 'win32').at(-1)).toMatch(/\\Steam$/);
});

it('reconhece os processos abertos da pasta do jogo', () => {
  const output = [
    '10 C:\\Games\\Loop Hero\\Loop Hero.exe',
    '11 c:\\games\\loop hero\\bin\\crash.exe',
    '12 C:\\Games\\Loop Hero 2\\game.exe',
    '13 D:\\Games\\Loop Hero\\game.exe',
    'texto solto',
  ].join('\r\n');
  expect(filterProcessesIn(output, 'C:\\Games\\Loop Hero')).toEqual([10, 11]);
});

it('não mede pastas do Windows como se fossem de um jogo', () => {
  const isGame = (target: string) => isGameDirectory(target, 'C:\\Users\\bea', 'win32');
  for (const target of [
    'C:\\', 'D:\\', 'C:\\Users', 'C:\\Users\\bea', 'C:\\Users\\bea\\Downloads',
    'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\Windows\\System32',
  ]) {
    expect(isGame(target), target).toBe(false);
  }
  for (const target of [
    'C:\\Program Files\\Epic Games\\Hades', 'C:\\Users\\bea\\Games\\Hades', 'D:\\Hades',
  ]) {
    expect(isGame(target), target).toBe(true);
  }
});

it('instala e abre sem Wine', async () => {
  const database = openDatabase(':memory:');
  try {
    const game = { id: 1, external_id: 'app', title: 'Jogo' };
    await expect(getInstallOptions(database, directory, game, 'win32')).resolves.toEqual({
      installDirectory: path.join(directory, 'Games'),
      usesWine: false,
    });
    await expect(getLaunchCommand(database, directory, game, 'win32')).resolves.toEqual({
      args: ['launch', 'app', '--json'],
      env: {},
    });
    await expect(getUninstallOptions(database, directory, game, 'win32')).resolves.toEqual({
      winePrefix: null,
      prefixState: 'missing',
    });
    await saveGameSettings(database, directory, game, {}, 'win32');
    expect(new GameMonitor(directory, 'win32').getEnvironment({ id: 'x' }, { A: '1' })).toEqual({
      A: '1',
    });
  } finally {
    database.close();
  }
});

it('guarda a sessão da Epic só durante a operação e limpa o que sobrou', async () => {
  vi.stubEnv('LOCALAPPDATA', directory);
  const session = new LegendarySession({
    userDataPath: path.join(directory, 'dados'),
    safeStorage: {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (text: string) => Buffer.from(text).reverse(),
      decryptStringAsync: async (data: Buffer) => ({ result: Buffer.from(data).reverse().toString() }),
    },
    getBinaryPath: async () => '',
    platform: 'win32',
  });
  const runtime = await session.getRuntimeDirectory();
  expect(runtime).toBe(path.join(directory, 'Bealight', 'epic-session'));
  for (const name of ['session-antiga', 'ownership-antiga']) {
    mkdirSync(path.join(runtime, name));
    writeFileSync(path.join(runtime, name, 'user.json'), 'segredo');
  }
  await session.clearLeftovers();
  expect(readdirSync(runtime)).toEqual([]);

  await session.storeCredentials({ refresh_token: 'segredo' });
  const profile = await session.prepareProfile({ restoreCredentials: true });
  expect(existsSync(path.join(profile, 'user.json'))).toBe(true);
  await session.persistNonSecretCache(profile);
  await session.cleanupProfile(profile);
  expect(readdirSync(runtime)).toEqual([]);
  expect(existsSync(path.join(session.cacheDirectory, 'user.json'))).toBe(false);
});

describe.runIf(onWindows)('no Windows', () => {
  it('não abre o navegador do sistema no login', () => {
    const [command, ...args] = getSilentBrowser('win32')
      .replace('%s', 'https://legendary.gl/epiclogin')
      .split(' ');
    expect(spawnSync(command, args).status).toBe(0);
  });

  // O jogo é uma cópia do próprio Node, aberta de dentro da pasta de instalação.
  async function openGame(script: string) {
    const install = path.join(directory, 'jogo');
    const profile = path.join(directory, 'perfil');
    const runtime = path.join(directory, 'sessao');
    for (const folder of [install, path.join(profile, 'tmp'), runtime]) {
      mkdirSync(folder, { recursive: true });
    }
    copyFileSync(process.execPath, path.join(install, 'jogo.exe'));
    writeFileSync(path.join(install, 'jogo.js'), script);
    const token = path.join(profile, 'tmp', 'posse.ovt');
    writeFileSync(token, 'comprovante');
    const params = {
      launch_command: [],
      game_parameters: ['jogo.js'],
      user_parameters: [],
      egl_parameters: [`-epicovt=${token}`],
      game_directory: install,
      game_executable: 'jogo.exe',
      working_directory: install,
      environment: {},
    };
    const session = {
      getRuntimeDirectory: async () => runtime,
      runCommands: async (
        _commands: string[][],
        { readResult }: { readResult: (output: string[], profile: string) => Promise<unknown> },
      ) => readResult([JSON.stringify(params)], profile),
    };
    const monitor = new GameMonitor(path.join(directory, 'dados'));
    const states: string[] = [];
    monitor.on('change', ({ state }: { state: string }) => states.push(state));
    const game = { id: 1, title: 'Jogo', install_path: install };
    await launchEpicGame(session, monitor, game, async () => ({ args: ['launch'], env: {} }));
    return { install, monitor, runtime, states, token };
  }

  it('abre o jogo com o comprovante de posse e o encerra', async () => {
    const { install, monitor, runtime, states, token } = await openGame(
      `require('node:fs').writeFileSync('recebido', process.argv.at(-1));
       setTimeout(() => {}, 60000);`,
    );
    expect(states.at(-1)).toBe('running');
    expect(existsSync(token)).toBe(false);
    await vi.waitFor(() => expect(existsSync(path.join(install, 'recebido'))).toBe(true), 10000);
    expect(readdirSync(runtime)).toHaveLength(1);
    await monitor.stop(1);
    await vi.waitFor(() => expect(states.at(-1)).toBe('ended'), 30000);
    await vi.waitFor(() => expect(readdirSync(runtime)).toEqual([]), 5000);
  }, 60000);

  it('continua acompanhando quando o iniciador fecha e deixa o jogo aberto', async () => {
    const { install, monitor, states } = await openGame(
      `require('node:child_process')
         .spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore' })
         .unref();
       require('node:fs').writeFileSync('fechou', '');`,
    );
    await vi.waitFor(() => expect(existsSync(path.join(install, 'fechou'))).toBe(true), 10000);
    await new Promise((resolve) => setTimeout(resolve, 6000));
    expect(states.at(-1)).toBe('running');
    await monitor.stop(1);
    await vi.waitFor(() => expect(states.at(-1)).toBe('ended'), 40000);
  }, 90000);
});
