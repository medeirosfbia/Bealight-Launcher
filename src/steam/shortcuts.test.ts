import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const { listGames, openDatabase } = require('../database.js');
const { getCoverPaths, getShortcutUrl, refreshSteamShortcuts } = require('./shortcuts.js');

let home: string;
let config: string;

const text = (key: string, value: string) => Buffer.from(`\x01${key}\0${value}\0`);
const number = (key: string, value: number) => {
  const data = Buffer.alloc(4);
  data.writeUInt32LE(value);
  return Buffer.concat([Buffer.from(`\x02${key}\0`), data]);
};
const map = (key: string, ...items: Buffer[]) =>
  Buffer.concat([Buffer.from(`\0${key}\0`), ...items, Buffer.from([8])]);

function writeShortcuts(games: Array<{ id: number; name: string; exe: string; hidden?: number }>) {
  const shortcuts = games.map((game, index) =>
    map(
      String(index),
      number('appid', game.id),
      text('AppName', game.name),
      text('Exe', `"${game.exe}"`),
      number('IsHidden', game.hidden ?? 0),
      number('LastPlayTime', 1700000000),
      map('tags'),
    ),
  );
  writeFileSync(
    path.join(config, 'shortcuts.vdf'),
    Buffer.concat([map('shortcuts', ...shortcuts), Buffer.from([8])]),
  );
}

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'bealight-shortcuts-'));
  const steam = path.join(home, '.local/share/Steam');
  config = path.join(steam, 'userdata/1/config');
  mkdirSync(path.join(config, 'grid'), { recursive: true });
  mkdirSync(path.join(steam, 'config'));
  writeFileSync(
    path.join(steam, 'config/loginusers.vdf'),
    '"users" { "76561197960265729" { "timestamp" "1" } }',
  );
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

it.skipIf(process.platform !== 'linux')('lists shortcuts once, with the covers chosen in Steam', async () => {
  const [first, second] = ['first.exe', 'second.exe'].map((name) => path.join(home, name));
  writeFileSync(first, '');
  writeFileSync(second, '');
  writeFileSync(path.join(config, 'grid/3000000001p.png'), '');
  const heroic = path.join(home, '.config/heroic/sideload_apps');
  mkdirSync(heroic, { recursive: true });
  writeFileSync(
    path.join(heroic, 'library.json'),
    JSON.stringify({
      games: [{ app_name: 'X', title: 'B', is_installed: true, install: { executable: second } }],
    }),
  );
  writeShortcuts([
    { id: 3000000001, name: 'first.exe', exe: first },
    { id: 3000000002, name: 'Also in Heroic', exe: second },
    { id: 3000000003, name: 'Hidden', exe: first, hidden: 1 },
    { id: 3000000004, name: 'Missing', exe: path.join(home, 'missing') },
  ]);
  const database = openDatabase(path.join(home, 'biblioteca.db'));
  try {
    expect(await refreshSteamShortcuts(database, home)).toBe(true);
    expect(listGames(database, { store: 'external' })).toMatchObject([
      {
        title: 'first',
        external_id: '3000000001',
        installed_by: 'steam',
        last_played_at: '2023-11-14T22:13:20.000Z',
        portrait_url: expect.stringMatching(
          /^bealight-cover:\/\/steam\/1\/3000000001p\.png\?v=\d+$/,
        ),
      },
    ]);
    expect(await refreshSteamShortcuts(database, home)).toBe(false);

    writeFileSync(path.join(config, 'shortcuts.vdf'), 'broken');
    await expect(refreshSteamShortcuts(database, home)).rejects.toThrow('inválido');
    expect(listGames(database, {})).toHaveLength(1);
  } finally {
    database.close();
  }
});

it.skipIf(process.platform === 'win32')('builds shortcut addresses and serves nothing but covers', () => {
  expect(getShortcutUrl('3276699229')).toBe('steam://rungameid/14073316027416969216');
  expect(() => getShortcutUrl('1/../2')).toThrow('Atalho da Steam inválido');

  expect(getCoverPaths('/h', 'bealight-cover://steam/1/10p.png?v=1', 'linux')[0]).toBe(
    '/h/.local/share/Steam/userdata/1/config/grid/10p.png',
  );
  for (const address of ['steam/1/../../x.png', 'steam/1/%2e%2e%2fx.png', 'steam/1/a.vdf', 'x/1/10.png', 'steam/']) {
    expect(getCoverPaths('/h', `bealight-cover://${address}`, 'linux')).toEqual([]);
  }
});
