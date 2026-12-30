import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { LegendarySession } = require('./session.js');
const { GameMonitor, parseMessageBoxes } = require('./game-monitor.js');
const { describeLaunchFailure, launchEpicGame } = require('./launch.js');

const game = { id: 1, title: 'Game' };
interface Run {
  state: string;
  message: string | null;
  step: string | null;
}

function createMonitor() {
  const monitor = new GameMonitor(directory);
  const changes: Run[] = [];
  monitor.on('change', (run: Run) => changes.push(run));
  return { monitor, changes };
}

let directory: string;
let runtime: string;

function writeScript(name: string, body: string) {
  const file = path.join(directory, name);
  writeFileSync(file, `#!/usr/bin/env node\nconst fs = require('node:fs');\nconst path = require('node:path');\n${body}`);
  chmodSync(file, 0o755);
  return file;
}

function createSession(legendary: string) {
  const session = new LegendarySession({
    userDataPath: directory,
    safeStorage: {},
    getBinaryPath: async () => legendary,
  });
  const profile = path.join(directory, 'profile');
  mkdirSync(path.join(profile, 'tmp'), { recursive: true });
  session.prepareProfile = async () => profile;
  session.storeCredentialsFromProfile = async () => true;
  session.getRuntimeDirectory = async () => runtime;
  return session;
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'biblioteca-launch-'));
  runtime = path.join(directory, 'runtime');
  mkdirSync(runtime);
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.skipIf(process.platform === 'win32')('Epic game launch', () => {
  it('keeps the ownership token readable while the game runs, then erases it', async () => {
    const report = path.join(directory, 'report.json');
    const release = path.join(directory, 'release');
    const wrapper = writeScript(
      'wrapper',
      `const token = process.argv.find((value) => value.startsWith('-epicovt=')).slice(9);
fs.writeFileSync(process.env.REPORT + '.part', JSON.stringify({
  args: process.argv.slice(2), token: fs.readFileSync(token, 'utf8'),
  shared: process.env.PRESSURE_VESSEL_FILESYSTEMS_RO, tokenPath: token, gameId: process.env.GAMEID,
}));
fs.renameSync(process.env.REPORT + '.part', process.env.REPORT);
const timer = setInterval(() => { if (fs.existsSync(${JSON.stringify(release)})) clearInterval(timer); }, 20);`,
    );
    const legendary = writeScript(
      'legendary',
      `const token = path.join(process.env.LEGENDARY_CONFIG_PATH, 'tmp', 'game.ovt');
fs.writeFileSync(token, 'token');
console.log(JSON.stringify({
  launch_command: [${JSON.stringify(wrapper)}], game_directory: ${JSON.stringify(directory)},
  game_executable: 'game.exe', working_directory: ${JSON.stringify(directory)},
  game_parameters: ['-game'], user_parameters: [], egl_parameters: ['-epicovt=' + token],
  environment: {},
}));`,
    );
    const session = createSession(legendary);
    const { monitor } = createMonitor();
    await launchEpicGame(session, monitor, game, async () => ({
      args: ['launch'],
      env: { REPORT: report, GAMEID: 'umu-1' },
    }));
    await expect(
      launchEpicGame(session, monitor, game, async () => ({ args: [], env: {} })),
    ).rejects.toThrow('já está aberto');
    await vi.waitFor(() => expect(existsSync(report)).toBe(true), 4000);

    const seen = JSON.parse(readFileSync(report, 'utf8'));
    expect(seen).toMatchObject({ token: 'token', gameId: 'umu-1' });
    expect(seen.args.slice(0, 2)).toEqual([path.join(directory, 'game.exe'), '-game']);
    expect(seen.shared).toBe(path.dirname(seen.tokenPath));
    expect(existsSync(seen.tokenPath)).toBe(true);
    // O comprovante não pode ir para o cache em disco.
    expect(readdirSync(path.join(session.cacheDirectory, 'tmp'))).toEqual([]);

    writeFileSync(release, '');
    await vi.waitFor(() => expect(readdirSync(runtime)).toEqual([]), 4000);
  });

  it('explains why Legendary refused to launch', async () => {
    const legendary = writeScript(
      'legendary',
      `process.stderr.write('[cli] ERROR: Game is out of date, please update'); process.exitCode = 1;`,
    );
    const { monitor, changes } = createMonitor();
    await expect(
      launchEpicGame(createSession(legendary), monitor, game, async () => ({
        args: ['launch'],
        env: {},
      })),
    ).rejects.toThrow('atualização pendente');
    expect(monitor.isRunning(1)).toBe(false);
    expect(changes.map((run) => run.state)).toEqual(['starting', 'ended']);
    expect(describeLaunchFailure('')).toBe('Não foi possível iniciar o jogo Epic.');
  });

  it('erases the token when the game cannot be started', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const legendary = writeScript(
      'legendary',
      `const token = path.join(process.env.LEGENDARY_CONFIG_PATH, 'tmp', 'game.ovt');
fs.writeFileSync(token, 'token');
console.log(JSON.stringify({
  launch_command: ['/missing/umu-run'], game_directory: '/x', game_executable: 'game.exe',
  working_directory: ${JSON.stringify(directory)}, game_parameters: [], user_parameters: [],
  egl_parameters: ['-epicovt=' + token], environment: {},
}));`,
    );
    const { monitor, changes } = createMonitor();
    await expect(
      launchEpicGame(createSession(legendary), monitor, game, async () => ({
        args: ['launch'],
        env: {},
      })),
    ).rejects.toThrow('Não foi possível abrir o jogo');
    expect(changes.at(-1)?.state).toBe('ended');
    expect(readdirSync(runtime)).toEqual([]);
  });

  async function play(body: string) {
    const wrapper = writeScript('wrapper', body);
    const legendary = writeScript(
      'legendary',
      `console.log(JSON.stringify({
  launch_command: [${JSON.stringify(wrapper)}], game_directory: '/x', game_executable: 'game.exe',
  working_directory: ${JSON.stringify(directory)}, game_parameters: [], user_parameters: [],
  egl_parameters: [], environment: {},
}));`,
    );
    const context = createMonitor();
    await launchEpicGame(createSession(legendary), context.monitor, game, async () => ({
      args: ['launch'],
      env: {},
    }));
    return context;
  }

  it('closes a game that shows an error box and reports its text', async () => {
    const { monitor, changes } = await play(
      `console.error('00e4:trace:msgbox:MSGBOX_OnInit L"cDevice2 failed\\\\nTente \\\\"modo janela\\\\""');
setInterval(() => {}, 1000);`,
    );
    await vi.waitFor(() => expect(monitor.isRunning(1)).toBe(false), 4000);
    expect(changes.at(-1)).toMatchObject({
      state: 'failed',
      message: 'O jogo mostrou um erro e foi encerrado: “cDevice2 failed\nTente "modo janela"”',
    });
  });

  it('keeps the game open for other messages and stops it on request', async () => {
    const { monitor, changes } = await play(
      `console.error('00e4:trace:msgbox:MSGBOX_OnInit L"Deseja jogar em tela cheia?"');
setInterval(() => {}, 1000);`,
    );
    await vi.waitFor(() => expect(changes.at(-1)?.message).toContain('tela cheia'), 4000);
    expect(monitor.isRunning(1)).toBe(true);
    await monitor.stop(1);
    await vi.waitFor(() => expect(changes.at(-1)?.state).toBe('ended'), 4000);
  });

  it('reports a game that closes right after opening', async () => {
    const { changes } = await play('process.exitCode = 1;');
    await vi.waitFor(() => expect(changes.at(-1)?.state).toBe('failed'), 4000);
    expect(changes.at(-1)?.message).toContain('fechou logo depois de abrir');
  });

  it('hides crash windows and accepts the Unity crash that happens on exit', async () => {
    const { changes } = await play(
      `const hidden = process.env.WINEDLLOVERRIDES.split(';');
if (hidden.includes('UnityCrashHandler64.exe=d') && hidden.includes('winedbg.exe=d')) {
  console.error('wine: Call from 00006FFFFFF99AE0 to unimplemented function UIAutomationCore.DLL.UiaDisconnectAllProviders, aborting');
}
process.exitCode = 1;`,
    );
    await vi.waitFor(() => expect(changes.at(-1)?.state).toBe('ended'), 4000);
  });

  async function playWithComponents(umu: string, protonPath?: string) {
    mkdirSync(path.join(directory, 'bin'), { recursive: true });
    writeScript('bin/umu-run', umu);
    vi.stubEnv('PATH', `${path.join(directory, 'bin')}${path.delimiter}${process.env.PATH}`);
    const legendary = writeScript(
      'legendary',
      `console.log(JSON.stringify({
  launch_command: ['umu-run'], game_directory: '/x', game_executable: 'game.exe',
  working_directory: ${JSON.stringify(directory)}, game_parameters: [], user_parameters: [],
  egl_parameters: [], environment: {},
}));`,
    );
    const context = createMonitor();
    const launched = launchEpicGame(createSession(legendary), context.monitor, game, async () => ({
      args: ['launch'],
      env: { WINEPREFIX: directory, ...(protonPath ? { PROTONPATH: protonPath } : {}) },
      fixes: { components: ['vcrun2022', 'd3dcompiler_47'] },
    }));
    return { ...context, launched };
  }

  it('installs only the missing components before opening the game', async () => {
    writeFileSync(path.join(directory, 'winetricks.log'), 'vcrun2022\n');
    const { changes, launched } = await playWithComponents(
      `const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(path.join(directory, 'calls'))}, args.join(' ') + '\\n');
if (args[0] === 'winetricks') {
  console.error('trace:msgbox:MSGBOX_OnInit L"install error"');
  fs.appendFileSync(path.join(process.env.WINEPREFIX, 'winetricks.log'), args.slice(1).join('\\n') + '\\n');
}`,
    );
    await launched;
    await vi.waitFor(() => expect(changes.at(-1)?.state).toBe('failed'), 4000);
    expect(readFileSync(path.join(directory, 'calls'), 'utf8')).toBe(
      'winetricks d3dcompiler_47\n/x/game.exe\n',
    );
    expect(changes.some((run) => run.step?.includes('d3dcompiler_47'))).toBe(true);
    // A caixa mostrada pelo instalador não é uma falha do jogo.
    expect(changes.at(-1)?.message).toContain('fechou logo depois de abrir');
  });

  it('explains which component is missing when it cannot be installed', async () => {
    const { changes, launched } = await playWithComponents('process.exitCode = 1;', '/valve/proton');
    await launched;
    await vi.waitFor(() => expect(changes.at(-1)?.state).toBe('failed'), 4000);
    expect(changes.at(-1)?.message).toContain('d3dcompiler_47');
    expect(changes.at(-1)?.message).toContain('GE-Proton');
  });

  it('stops while the components are being installed', async () => {
    const { monitor, changes, launched } = await playWithComponents(
      `fs.writeFileSync(${JSON.stringify(path.join(directory, 'installing'))}, ''); setInterval(() => {}, 1000);`,
    );
    await vi.waitFor(() => expect(existsSync(path.join(directory, 'installing'))).toBe(true), 4000);
    await monitor.stop(1);
    await launched;
    expect(changes.at(-1)?.state).toBe('ended');
    expect(monitor.isRunning(1)).toBe(false);
  });

  it('runs bundled installers once and opens the game through the fake launcher', async () => {
    const calls = path.join(directory, 'calls');
    mkdirSync(path.join(directory, 'bin'));
    writeScript(
      'bin/umu-run',
      `fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify([process.env.STEAM_COMPAT_INSTALL_PATH, ...process.argv.slice(2)]) + '\\n');
console.log('AUTH_PASSWORD=secret'); console.error('Proton: ok');`,
    );
    vi.stubEnv('PATH', `${path.join(directory, 'bin')}${path.delimiter}${process.env.PATH}`);
    writeFileSync(path.join(directory, 'Setup.exe'), '');
    const legendary = writeScript(
      'legendary',
      `console.log(JSON.stringify({
  launch_command: ['umu-run'], game_directory: '/x', game_executable: 'game.exe',
  working_directory: ${JSON.stringify(directory)}, game_parameters: [], user_parameters: [],
  egl_parameters: ['-epicusername=Foo Bar', '-epicapp=1'], environment: {},
}));`,
    );
    const { monitor, changes } = createMonitor();
    for (let round = 0; round < 2; round += 1) {
      changes.length = 0;
      await launchEpicGame(createSession(legendary), monitor, { ...game, install_path: directory }, async () => ({
        args: ['launch'],
        env: { WINEPREFIX: directory },
        fixes: { setupPrograms: ['Setup.exe'], getFakeLauncher: async () => '/fake.exe' },
      }));
      await vi.waitFor(() => expect(changes.at(-1)?.state).toBe('failed'), 4000);
      // A saída do iniciador traz o código de login e não pode ir para o log.
      const log = readFileSync(monitor.getLogPath(1), 'utf8');
      expect(log.trimEnd().split('\n').at(-1)).toBe('Proton: ok');
      expect(log.match(/secret/g)?.length ?? 0).toBe(round === 0 ? 1 : 0);
    }
    const launched = ['/x', '/fake.exe', '/x/game.exe', '"-epicusername=Foo Bar"', '-epicapp=1'];
    expect(readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line))).toEqual([
      [directory, path.join(directory, 'Setup.exe')],
      launched,
      launched,
    ]);
  });

  it('decodes the text Wine writes to the log', () => {
    expect(
      parseMessageBoxes('0024:trace:msgbox:MSGBOX_OnInit L"N\\00e3o abriu\\nC:\\\\\\\\jogo"\n'),
    ).toEqual(['Não abriu\nC:\\\\jogo']);
  });
});
