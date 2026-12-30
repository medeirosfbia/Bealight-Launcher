import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../database.js');
const { CloudSaves, chooseAction, parseCloudDate } = require('./cloud-saves.js');
const { createFilter } = require('./save-files.js');
const { LegendarySession } = require('./session.js');

// Imita o "sync-saves" do Legendary: mesmas opções, mensagens e ordem de decisões.
const LEGENDARY = `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
const [, app, ...args] = process.argv.slice(2);
const has = (name) => args.includes(name);
const option = (name) => (has(name) ? args[args.indexOf(name) + 1] : null);
const root = process.env.FAKE_CLOUD, log = (text) => console.error('[cli] INFO: ' + text);
fs.appendFileSync(path.join(root, 'calls'), args.join(' ') + '\\n');
const mode = fs.existsSync(path.join(root, 'mode')) ? fs.readFileSync(path.join(root, 'mode'), 'utf8') : '';
if (mode === 'offline') { log('Login failed! Cannot continue'); process.exit(1); }
const file = path.join(process.env.LEGENDARY_CONFIG_PATH, 'installed.json');
const installed = JSON.parse(fs.readFileSync(file, 'utf8')), game = installed[app];
if (option('--save-path')) game.save_path = option('--save-path');
if (!game.save_path) {
  game.save_path = path.join(process.env.WINEPREFIX, 'drive_c/users/steamuser/Documents/Jogo');
  fs.mkdirSync(game.save_path, { recursive: true });
}
fs.writeFileSync(file, JSON.stringify(installed));
const list = (dir) => fs.readdirSync(dir).filter((name) => fs.statSync(path.join(dir, name)).isFile());
const versions = path.join(root, 'versions');
const latest = fs.readdirSync(versions).sort().at(-1);
const local = Math.max(0, ...list(game.save_path).map((name) => fs.statSync(path.join(game.save_path, name)).mtimeMs));
const show = (date) => new Date(date).toISOString().slice(0, 19).replace('T', ' ');
const cloud = latest && Number(latest.split('_')[1]);
if (!latest && !local) { log('No cloud or local savegame found.'); process.exit(0); }
const newer = latest && (!local || cloud > local + 60000);
if (has('--force-download') || (newer && !has('--force-upload'))) {
  if (newer) log('- Cloud save date: ' + show(cloud));
  if (has('--skip-download')) process.exit(0);
  for (const name of list(path.join(versions, latest))) {
    if (mode === 'incomplete') { log('Chunk x not in file list, save data may be incomplete!'); break; }
    fs.copyFileSync(path.join(versions, latest, name), path.join(game.save_path, name));
    fs.utimesSync(path.join(game.save_path, name), cloud / 1000, cloud / 1000);
  }
} else {
  if (has('--skip-upload')) process.exit(0);
  if (mode !== 'lost') {
    const target = path.join(versions, String(fs.readdirSync(versions).length).padStart(3, '0') + '_' + Math.floor(local / 1000) * 1000);
    fs.mkdirSync(target);
    for (const name of list(game.save_path).filter((name) => name.endsWith('.sav'))) {
      fs.copyFileSync(path.join(game.save_path, name), path.join(target, name));
    }
  }
  log('Finished uploading savegame.');
}
`;

it('só troca saves sozinho quando um dos lados não mudou', () => {
  const record = { fingerprint: 'a', remote_date: '1' };
  const local = (fingerprint: string) => ({ fingerprint });
  expect(chooseAction({ record, local: local('a'), remote: '1' })).toBe('synced');
  expect(chooseAction({ record, local: local('b'), remote: '1' })).toBe('upload');
  expect(chooseAction({ record, local: local('a'), remote: '2' })).toBe('download');
  expect(chooseAction({ record, local: local('b'), remote: '2' })).toBe('compare');
  expect(chooseAction({ local: local('a'), remote: '1' })).toBe('compare');
  expect(chooseAction({ local: local('a'), remote: null })).toBe('upload');
  expect(chooseAction({ record, local: null, remote: '1' })).toBe('download');
  expect(chooseAction({ record, local: null, remote: null })).toBe('empty');
});

it('recusa uma resposta que não entende', () => {
  expect(parseCloudDate('- Cloud save date: 2026-12-30 17:15:18')).toBe('2026-12-30T17:15:18.000Z');
  expect(parseCloudDate('No cloud or local savegame found.')).toBeNull();
  expect(() => parseCloudDate('outra coisa')).toThrow('Não foi possível entender');
});

it('escolhe os mesmos arquivos que o Legendary', () => {
  const twenty = createFilter({ include: ['*.sav', '*.key'], exclude: null });
  expect(['a.sav', 'x/b.key', 'c.log'].filter(twenty)).toEqual(['a.sav', 'x/b.key']);
  const dungeons = createFilter({ include: ['savegames/', 'config.cfg'], exclude: null });
  expect(['savegames/1', 'config.cfg', 'outro/savegames/1'].filter(dungeons)).toEqual([
    'savegames/1',
    'config.cfg',
  ]);
  const tokyo = createFilter({ include: null, exclude: ['Logs/', 'x(1).txt'] });
  expect(['Logs/a', 'x(1).txt', 'save'].filter(tokyo)).toEqual(['save']);
});

describe.skipIf(process.platform === 'win32')('sincronização dos saves', () => {
  let root: string;
  let cloud: string;
  let saves: string;
  let prefix: string;
  let service: any;
  let database: any;
  let open = false;
  const game = { id: 1, external_id: 'app', title: 'Jogo', installed: 1, installed_by: null, install_path: '/jogos/app' };

  const write = (name: string, content: string, date = '2026-12-01T12:00:00Z') => {
    mkdirSync(saves, { recursive: true });
    writeFileSync(path.join(saves, name), content);
    utimesSync(path.join(saves, name), new Date(date), new Date(date));
  };
  const read = (name = 'a.sav') => readFileSync(path.join(saves, name), 'utf8');
  const putInCloud = (content: string, date: string) => {
    const versions = path.join(cloud, 'versions');
    const target = path.join(
      versions,
      `${String(readdirSync(versions).length).padStart(3, '0')}_${Date.parse(date)}`,
    );
    mkdirSync(target);
    writeFileSync(path.join(target, 'a.sav'), content);
  };
  const readCloud = () => {
    const versions = path.join(cloud, 'versions');
    const latest = readdirSync(versions).sort().at(-1);
    return latest ? readFileSync(path.join(versions, latest, 'a.sav'), 'utf8') : null;
  };
  const setMode = (mode: string) => writeFileSync(path.join(cloud, 'mode'), mode);
  const backups = () => {
    const folder = service.getBackupPath(game);
    return existsSync(folder)
      ? readdirSync(folder).sort().map((name) => [
          name.split(' ').at(-1),
          readFileSync(path.join(folder, name, 'a.sav'), 'utf8'),
        ])
      : [];
  };

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'bealight-saves-'));
    cloud = path.join(root, 'cloud');
    prefix = path.join(root, 'prefix');
    saves = path.join(prefix, 'drive_c/users/steamuser/Documents/Jogo');
    mkdirSync(path.join(cloud, 'versions'), { recursive: true });
    mkdirSync(prefix);
    writeFileSync(path.join(prefix, 'user.reg'), '');
    process.env.FAKE_CLOUD = cloud;
    const binary = path.join(root, 'legendary');
    writeFileSync(binary, LEGENDARY);
    chmodSync(binary, 0o755);

    const session = new LegendarySession({
      userDataPath: root,
      safeStorage: {
        isAsyncEncryptionAvailable: async () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
        encryptStringAsync: async (text: string) => Buffer.from(text),
        decryptStringAsync: async (data: Buffer) => ({ result: data.toString() }),
      },
      getBinaryPath: async () => binary,
    });
    await session.storeCredentials({ refresh_token: 'teste' });
    mkdirSync(path.join(session.cacheDirectory, 'metadata'), { recursive: true });
    writeFileSync(
      path.join(session.cacheDirectory, 'metadata/app.json'),
      JSON.stringify({
        metadata: {
          customAttributes: {
            CloudSaveFolder: { value: '{UserDir}/Jogo/' },
            CloudIncludeList: { value: '*.sav' },
          },
        },
      }),
    );
    writeFileSync(
      path.join(session.cacheDirectory, 'installed.json'),
      JSON.stringify({ app: { save_path: '/pasta/antiga' } }),
    );

    database = openDatabase(':memory:');
    database
      .prepare(
        `INSERT INTO games (id, platform, external_id, title, created_at, updated_at)
         VALUES (1, 'epic', 'app', 'Jogo', '', '')`,
      )
      .run();
    open = false;
    service = new CloudSaves({
      database,
      session,
      userDataPath: root,
      home: path.join(root, 'home'),
      getPrefix: async () => prefix,
      isGameOpen: async () => open,
    });
  });

  afterEach(() => {
    delete process.env.FAKE_CLOUD;
    database.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('envia, confere na nuvem e depois só envia o que mudou', async () => {
    write('a.sav', 'fase 1');
    write('jogo.log', 'não é save');
    await expect(service.getStatus(game)).resolves.toMatchObject({ supported: true, syncedAt: null });
    await expect(service.sync(game)).resolves.toEqual({ state: 'uploaded' });
    expect(readCloud()).toBe('fase 1');
    await expect(service.getStatus(game)).resolves.toMatchObject({ pending: false, error: null });

    // Uma data nova, sem progresso novo, não envia nada.
    write('a.sav', 'fase 1', '2026-12-05T12:00:00Z');
    write('jogo.log', 'mudou');
    await expect(service.sync(game)).resolves.toEqual({ state: 'synced' });
    expect(readdirSync(path.join(cloud, 'versions'))).toHaveLength(1);

    write('a.sav', 'fase 2', '2026-12-06T12:00:00Z');
    await expect(service.getStatus(game)).resolves.toMatchObject({ pending: true });
    await expect(service.sync(game)).resolves.toEqual({ state: 'uploaded' });
    expect(readCloud()).toBe('fase 2');
    expect(readdirSync(service.stagingDirectory)).toEqual([]);
  });

  it('baixa o progresso de outro computador e guarda o daqui', async () => {
    write('a.sav', 'fase 1');
    await service.sync(game);
    putInCloud('fase 5', '2026-12-10T12:00:00Z');
    await expect(service.sync(game)).resolves.toEqual({ state: 'downloaded' });
    expect(read()).toBe('fase 5');
    expect(backups()).toEqual([['computador', 'fase 1']]);

    // Saves apagados daqui, como ao reinstalar, voltam da nuvem.
    rmSync(saves, { recursive: true });
    await expect(service.sync(game)).resolves.toEqual({ state: 'downloaded' });
    expect(read()).toBe('fase 5');
  });

  it('pergunta quando os dois lados têm progresso diferente', async () => {
    write('a.sav', 'daqui', '2026-12-20T12:00:00Z');
    putInCloud('da nuvem', '2026-12-10T12:00:00Z');
    const conflict = await service.sync(game);
    expect(conflict).toMatchObject({
      state: 'conflict',
      local: { date: '2026-12-20T12:00:00.000Z' },
      remote: { date: '2026-12-10T12:00:00.000Z' },
    });
    expect([read(), readCloud()]).toEqual(['daqui', 'da nuvem']);

    const choice = { keep: 'cloud', local: conflict.local.id, remote: conflict.remote.id };
    // Se algo mudou depois da pergunta, a resposta não vale mais.
    write('a.sav', 'daqui, mais adiante', '2026-12-21T12:00:00Z');
    const again = await service.sync(game, { choice });
    expect(again.state).toBe('conflict');
    expect(read()).toBe('daqui, mais adiante');

    await expect(
      service.sync(game, { choice: { ...choice, local: again.local.id } }),
    ).resolves.toEqual({ state: 'downloaded' });
    expect(read()).toBe('da nuvem');
    expect(backups()).toEqual([['computador', 'daqui, mais adiante']]);
  });

  it('mantém os daqui guardando uma cópia dos da nuvem', async () => {
    write('a.sav', 'daqui', '2026-12-05T12:00:00Z');
    putInCloud('da nuvem', '2026-12-10T12:00:00Z');
    const { local, remote } = await service.sync(game);
    await expect(
      service.sync(game, { choice: { keep: 'local', local: local.id, remote: remote.id } }),
    ).resolves.toEqual({ state: 'uploaded' });
    expect([read(), readCloud()]).toEqual(['daqui', 'daqui']);
    expect(backups()).toEqual([['nuvem', 'da nuvem']]);
    await expect(service.sync(game)).resolves.toEqual({ state: 'synced' });
  });

  it('reconhece saves iguais sem perguntar', async () => {
    write('a.sav', 'igual', '2026-12-20T12:00:00Z');
    putInCloud('igual', '2026-12-10T12:00:00Z');
    await expect(service.sync(game)).resolves.toEqual({ state: 'synced' });
  });

  it('não toca nos saves quando o download vem incompleto', async () => {
    write('a.sav', 'fase 1');
    await service.sync(game);
    putInCloud('fase 5', '2026-12-10T12:00:00Z');
    setMode('incomplete');
    await expect(service.sync(game)).rejects.toThrow('não vieram completos');
    expect(read()).toBe('fase 1');
    await expect(service.getStatus(game)).resolves.toMatchObject({
      error: expect.stringContaining('não vieram completos'),
    });
  });

  it('não dá como enviado o que a nuvem não recebeu', async () => {
    write('a.sav', 'fase 1');
    setMode('lost');
    await expect(service.sync(game)).rejects.toThrow('não confere');
    await expect(service.getStatus(game)).resolves.toMatchObject({ syncedAt: null });
    setMode('offline');
    await expect(service.sync(game)).rejects.toThrow('Não foi possível entrar na Epic');
  }, 10000);

  it('espera o jogo fechar e a primeira abertura', async () => {
    write('a.sav', 'fase 1');
    open = true;
    await expect(service.sync(game)).rejects.toThrow('Feche o jogo');
    setTimeout(() => (open = false), 300);
    await expect(service.sync(game, { waitClosed: true })).resolves.toEqual({ state: 'uploaded' });
    rmSync(path.join(prefix, 'user.reg'));
    await expect(service.sync(game)).resolves.toEqual({ state: 'not-ready' });
    await expect(service.sync({ ...game, installed_by: 'heroic' })).resolves.toEqual({
      state: 'unsupported',
    });
  });

  it('recusa pastas que incluem outros arquivos', () => {
    const context = { game, support: { hasIncludeList: false }, prefix };
    for (const folder of [root, prefix, path.join(prefix, 'drive_c/users'), '/jogos/app', '{AppData}/x', null]) {
      expect(() => service.assertSaveDirectory(context, folder), String(folder)).toThrow();
    }
    expect(() => service.assertSaveDirectory(context, saves)).not.toThrow();
  });

  it('guarda só as cópias mais recentes', async () => {
    write('a.sav', 'x');
    for (let index = 0; index < 13; index += 1) {
      await service.backUp(game, saves, ['a.sav'], 'computador');
    }
    expect(backups()).toHaveLength(10);
  });
});
