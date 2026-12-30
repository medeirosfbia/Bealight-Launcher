import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const { openDatabase } = require('./database.js');
const { getStorage, isGameDirectory } = require('./storage.js');

let home: string;
let database: any;

beforeEach(() => {
  home = realpathSync(mkdtempSync(path.join(tmpdir(), 'bealight-storage-')));
  database = openDatabase(path.join(home, 'data/biblioteca.db'));
});

afterEach(() => {
  database.close();
  rmSync(home, { recursive: true, force: true });
});

function addGame(platform: string, id: string, installPath: string | null, installedBy?: string) {
  return database
    .prepare(
      `INSERT INTO games (platform, external_id, title, installed, install_path, installed_by,
                          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, '', '')`,
    )
    .run(platform, id, id, installPath ? 1 : 0, installPath, installedBy ?? null)
    .lastInsertRowid;
}

function writeFile(name: string, kib: number) {
  const file = path.join(home, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, Buffer.alloc(kib * 1024, 1));
  return path.dirname(file);
}

it('mede os jogos instalados e separa o que o Proton guarda', async () => {
  const steamPath = writeFile('Steam/steamapps/common/Jogo/dados.bin', 512);
  writeFile('Steam/steamapps/common/Jogo/pasta/mais.bin', 256);
  writeFile('Steam/steamapps/compatdata/10/pfx/arquivo.bin', 128);
  const steam = addGame('steam', '10', steamPath);
  const heroic = addGame('external', 'a', writeFile('Games/A/a.bin', 64), 'heroic');
  // Dois atalhos para a mesma pasta não ocupam o dobro.
  addGame('external', 'b', path.join(home, 'Games/A'), 'heroic');

  const { disks, sizes } = await getStorage(database, home, 'linux');

  const kib = (bytes: number) => Math.round(bytes / 1024 / 16) * 16;
  expect(kib(sizes[steam].installed)).toBe(768);
  expect(kib(sizes[steam].extra)).toBe(128);
  expect(kib(sizes[heroic].installed)).toBe(64);
  expect(disks).toHaveLength(1);
  expect(kib(disks[0].games)).toBe(960);
  expect(disks[0].total).toBeGreaterThan(disks[0].free);
});

it('usa o tamanho informado pela Epic no que não está instalado', async () => {
  const id = addGame('epic', 'App', null);
  const other = addGame('epic', 'Outro', null);
  database
    .prepare('INSERT INTO epic_game_details (game_id, download_size, disk_size) VALUES (?, 5, 9)')
    .run(id);

  const { sizes } = await getStorage(database, home, 'linux');

  expect(sizes[id]).toEqual({ download: 5, disk: 9 });
  expect(sizes[other]).toBeUndefined();
});

it.skipIf(process.platform === 'win32')('não mede pastas que não são de um jogo', async () => {
  const id = addGame('external', 'x', writeFile('Downloads/x.exe', 64), 'steam');

  expect((await getStorage(database, home, 'linux')).sizes[id]).toBeUndefined();
  expect(isGameDirectory('/usr/bin', '/home/ana')).toBe(false);
  expect(isGameDirectory('/', '/home/ana')).toBe(false);
  expect(isGameDirectory('/home/ana', '/home/ana')).toBe(false);
  expect(isGameDirectory('/home/ana/Games/X', '/home/ana')).toBe(true);
  expect(isGameDirectory('/run/media/ana/Disco/X', '/home/ana')).toBe(true);
});
