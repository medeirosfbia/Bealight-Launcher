import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { getLibraryStatus, listGames, openDatabase } = require('../database.js');
const { SteamAccount, validateAccount } = require('./account.js');
const { getSteamActionUrl, refreshSteamInstalls, refreshSteamPlaytime, syncSteamLibrary } = require('./library.js');
const { findLocalAccount, parseVdf, readInstalledGames } = require('./local.js');

const account = { key: 'a'.repeat(32), steamId: '76561190000000001' };
let home: string;

function writeManifest(appId: number, flags: number, owner = account.steamId) {
  writeFileSync(
    path.join(home, `.local/share/Steam/steamapps/appmanifest_${appId}.acf`),
    `"AppState"\n{\n"appid" "${appId}"\n"StateFlags" "${flags}"\n"installdir" "Game ${appId}"\n"LastOwner" "${owner}"\n}`,
  );
}

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'bealight-steam-'));
  const steam = path.join(home, '.local/share/Steam');
  mkdirSync(path.join(steam, 'steamapps'), { recursive: true });
  mkdirSync(path.join(steam, 'config'));
  writeFileSync(
    path.join(steam, 'steamapps/libraryfolders.vdf'),
    `"libraryfolders" { "0" { "path" "${steam}" } "1" { "path" "/missing/disk" } }`,
  );
  writeFileSync(
    path.join(steam, 'config/loginusers.vdf'),
    `"users" {
      "76561190000000002" { "PersonaName" "Old" "timestamp" "1" }
      "76561190000000001" { "PersonaName" "A \\"B\\"" "timestamp" "2" }
    }`,
  );
});

afterEach(() => rmSync(home, { recursive: true, force: true }));

// Responde como a Steam: o jogo 20 é gratuito e o 30 é um programa.
function createFetch() {
  return vi.fn(async (url: URL) => {
    if (url.pathname.includes('GetOwnedGames')) {
      const games = [
        { appid: 10, name: 'Ten', playtime_forever: 90, rtime_last_played: 1700000000 },
        { appid: 20, name: 'Twenty', playtime_forever: 0, rtime_last_played: 0 },
        { appid: 30, name: 'Tool' },
      ];
      const free = url.searchParams.get('include_played_free_games') === '1';
      return Response.json({
        response: { games: games.filter((game) => free || game.appid !== 20) },
      });
    }
    return Response.json({
      response: {
        store_items: [
          {
            success: 1,
            appid: 10,
            type: 0,
            name: 'Ten HD',
            basic_info: { short_description: 'Descrição', developers: [{ name: 'Dev' }] },
            assets: {
              asset_url_format: 'steam/apps/10/${FILENAME}?t=1',
              library_capsule_2x: 'x/tall.jpg',
              library_hero: 'wide.jpg',
            },
          },
          { success: 1, appid: 30, type: 6, name: 'Tool' },
        ],
      },
    });
  });
}

describe.skipIf(process.platform === 'win32')('local Steam files', () => {
  it('finds the latest account and ignores unfinished downloads and missing disks', async () => {
    writeManifest(10, 4);
    writeManifest(20, 1026);
    expect(await findLocalAccount(home, 'linux')).toEqual({
      steamId: account.steamId,
      name: 'A "B"',
    });
    expect([...(await readInstalledGames(home, 'linux')).keys()]).toEqual(['10']);
  });

  it('reads nothing when Steam is not installed and rejects broken files', async () => {
    const empty = path.join(home, 'empty');
    expect(await findLocalAccount(empty, 'linux')).toBeNull();
    expect((await readInstalledGames(empty, 'linux')).size).toBe(0);
    expect(() => parseVdf('}')).toThrow('Arquivo da Steam inválido');
    expect(parseVdf('"__proto__" { "x" "1" }')).not.toHaveProperty('x');
  });
});

describe.skipIf(process.platform === 'win32')('Steam library', () => {
  it('imports games, separates free ones, and follows installs made by Steam', async () => {
    writeManifest(10, 4);
    const database = openDatabase(path.join(home, 'biblioteca.db'));
    try {
      const result = await syncSteamLibrary(database, account, home, createFetch());
      expect(result).toEqual({ added: 2, updated: 0, total: 2, warning: null });
      const [ten, twenty] = listGames(database, { store: 'steam' });
      expect(ten).toMatchObject({
        title: 'Ten HD',
        installed: 1,
        playtime_minutes: 90,
        access_types: 'owned',
        portrait_url:
          'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/10/x/tall.jpg?t=1',
      });
      expect(twenty).toMatchObject({ title: 'Twenty', installed: 0, access_types: 'free_to_play' });
      expect(getLibraryStatus(database, 'recent').featured).toHaveLength(1);

      expect(await refreshSteamInstalls(database, home)).toBe(false);
      writeManifest(20, 4);
      expect(await refreshSteamInstalls(database, home)).toBe(true);
      expect(listGames(database, { store: 'steam', installation: 'installed' })).toHaveLength(2);
      expect(
        await syncSteamLibrary(database, account, home, createFetch()),
      ).toMatchObject({ added: 0, updated: 2 });
    } finally {
      database.close();
    }
  });

  it('adds installed family games by itself and asks the store about tools only once', async () => {
    writeManifest(10, 4, '76561190000000009');
    writeManifest(30, 4);
    const database = openDatabase(path.join(home, 'biblioteca.db'));
    try {
      const store = createFetch();
      expect(await refreshSteamInstalls(database, home, store)).toBe(true);
      expect(listGames(database, {})).toMatchObject([
        { title: 'Ten HD', installed: 1, access_types: 'family_shared' },
      ]);
      expect(await refreshSteamInstalls(database, home, store)).toBe(false);
      expect(store).toHaveBeenCalledTimes(1);

      await syncSteamLibrary(database, account, home, createFetch());
      expect(listGames(database, { search: 'Ten' })).toMatchObject([{ access_types: 'owned' }]);
    } finally {
      database.close();
    }
  });

  it('explains a refused key without exposing it and records the failure', async () => {
    const database = openDatabase(path.join(home, 'biblioteca.db'));
    try {
      const refuse = async () => new Response('', { status: 401 });
      await expect(syncSteamLibrary(database, account, home, refuse)).rejects.toThrow(
        'A Steam recusou a chave',
      );
      const offline = async (url: URL) => {
        throw new Error(`failed ${url}`);
      };
      await expect(syncSteamLibrary(database, account, home, offline)).rejects.toThrow(
        /^Não foi possível falar com a Steam/,
      );
      const hidden = async () => Response.json({ response: {} });
      await expect(syncSteamLibrary(database, account, home, hidden)).rejects.toThrow(
        'A Steam não mostrou os jogos',
      );
      const runs = JSON.stringify(database.prepare('SELECT * FROM sync_runs').all());
      expect(runs).toContain('failed');
      expect(runs).not.toContain(account.key);
    } finally {
      database.close();
    }
  });

  it('only builds addresses for known actions and numeric games', () => {
    expect(getSteamActionUrl('play', '10')).toBe('steam://rungameid/10');
    expect(() => getSteamActionUrl('open', '10')).toThrow('Ação da Steam inválida');
    expect(() => getSteamActionUrl('play', '10/../x')).toThrow('Ação da Steam inválida');
  });
});

describe('Steam account', () => {
  const createStorage = (backend: string) => ({
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => backend,
    encryptStringAsync: async (text: string) => Buffer.from(text).map((byte) => byte ^ 1),
    decryptStringAsync: async (data: Buffer) => ({
      result: Buffer.from(data.map((byte) => byte ^ 1)).toString(),
    }),
  });

  it('stores the key encrypted and removes it', async () => {
    const steam = new SteamAccount({
      userDataPath: home,
      safeStorage: createStorage('gnome_libsecret'),
      platform: 'linux',
    });
    expect(await steam.read()).toBeNull();
    await steam.save(account);
    expect(readFileSync(steam.file, 'utf8')).not.toContain(account.key);
    expect(await steam.read()).toEqual(account);
    await steam.remove();
    expect(await steam.read()).toBeNull();
  });

  it('refuses unprotected storage and malformed input', async () => {
    const steam = new SteamAccount({
      userDataPath: home,
      safeStorage: createStorage('basic_text'),
      platform: 'linux',
    });
    await expect(steam.save(account)).rejects.toThrow('conectar a conta Steam');
    expect(() => validateAccount({ ...account, key: 'x' })).toThrow('32 letras e números');
    expect(() => validateAccount({ ...account, steamId: '1' })).toThrow('SteamID');
  });
});

it.skipIf(process.platform === 'win32')('completa o tempo dos jogos da família com os arquivos do cliente', async () => {
  const database = openDatabase(path.join(home, 'biblioteca.db'));
  const insert = database.prepare(
    `INSERT INTO games (platform, external_id, title, playtime_minutes, last_played_at,
                        created_at, updated_at)
     VALUES ('steam', ?, ?, ?, ?, '', '')`,
  );
  insert.run('10', 'Família', null, null);
  insert.run('20', 'Próprio', 500, '2026-01-01T00:00:00.000Z');
  const folder = path.join(
    home,
    '.local/share/Steam/userdata',
    String(BigInt(account.steamId) - 76561197960265728n),
    'config',
  );
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    path.join(folder, 'localconfig.vdf'),
    `"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" {
      "10" { "LastPlayed" "1700000000" "Playtime" "90" }
      "20" { "LastPlayed" "1700000000" "Playtime" "60" }
    } } } } }`,
  );

  expect(await refreshSteamPlaytime(database, home, account.steamId)).toBe(true);
  expect(listGames(database, {})).toMatchObject([
    { title: 'Família', playtime_minutes: 90, last_played_at: '2023-11-14T22:13:20.000Z' },
    { title: 'Próprio', playtime_minutes: 500, last_played_at: '2026-01-01T00:00:00.000Z' },
  ]);
  expect(await refreshSteamPlaytime(database, home, account.steamId)).toBe(false);
  expect(await refreshSteamPlaytime(database, home, '76561190000000009')).toBe(false);
  database.close();
});
