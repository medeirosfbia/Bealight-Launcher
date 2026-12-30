import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { listGames, openDatabase } = require('./database.js');
const temporaryDirectories: string[] = [];

function createDatabase() {
  const directory = mkdtempSync(path.join(tmpdir(), 'biblioteca-query-'));
  temporaryDirectories.push(directory);
  const database = openDatabase(path.join(directory, 'biblioteca.db'));
  const insertGame = database.prepare(
    `INSERT INTO games (platform, external_id, title, is_dlc, created_at, updated_at)
     VALUES (?, ?, ?, 0, ?, ?)`,
  );
  const addGame = (platform: string, externalId: string, title: string) =>
    insertGame.run(platform, externalId, title, '2026-12-30', '2026-12-30').lastInsertRowid;

  const familyGame = addGame('steam', '123', 'Family game');
  const freeGame = addGame('steam', '456', '100% Orange Juice');
  const installedFavorite = addGame('steam', '789', 'Installed favorite');
  addGame('epic', 'epic-id', 'Epic game');
  database
    .prepare('UPDATE games SET installed = 1, favorite = 1 WHERE id = ?')
    .run(installedFavorite);
  database
    .prepare(
      `INSERT INTO access_records (game_id, access_type, confidence, source)
       VALUES (?, ?, 'confirmed', ?)`,
    )
    .run(familyGame, 'family_shared', 'manual-confirmation');
  database
    .prepare(
      `INSERT INTO access_records (game_id, access_type, confidence, source)
       VALUES (?, ?, 'confirmed', ?)`,
    )
    .run(freeGame, 'free_to_play', 'store-check');

  return database;
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    rmSync(temporaryDirectories.pop()!, { recursive: true, force: true });
  }
});

describe('library game filters', () => {
  it('filters platform and access type without treating search wildcards as patterns', () => {
    const database = createDatabase();
    try {
      expect(listGames(database, { section: 'epic' }).map((game: { title: string }) => game.title)).toEqual([
        'Epic game',
      ]);
      expect(
        listGames(database, { section: 'family' }).map((game: { title: string }) => game.title),
      ).toEqual(['Family game']);
      expect(
        listGames(database, { section: 'free', search: '%' }).map(
          (game: { title: string }) => game.title,
        ),
      ).toEqual(['100% Orange Juice']);
      expect(listGames(database, { section: 'steam' })).toHaveLength(3);
      expect(listGames(database, { section: 'installed' }).map((game: { title: string }) => game.title))
        .toEqual(['Installed favorite']);
      expect(listGames(database, { section: 'favorites' }).map((game: { title: string }) => game.title))
        .toEqual(['Installed favorite']);
    } finally {
      database.close();
    }
  });

  it('combines the installation filter with the section', () => {
    const database = createDatabase();
    const titles = (filter: object) =>
      listGames(database, filter).map((game: { title: string }) => game.title);
    try {
      expect(titles({ section: 'steam', installation: 'installed' })).toEqual([
        'Installed favorite',
      ]);
      // Sem informação de instalação, o jogo conta como não instalado.
      expect(titles({ section: 'steam', installation: 'not-installed' })).toEqual([
        '100% Orange Juice',
        'Family game',
      ]);
      expect(() => titles({ installation: 'other' })).toThrow('Filtro de instalação inválido');
    } finally {
      database.close();
    }
  });

  it('rejects an unknown filter instead of silently returning another section', () => {
    const database = createDatabase();
    try {
      expect(() => listGames(database, { section: 'drop-table' })).toThrow(
        'Filtro de biblioteca inválido',
      );
    } finally {
      database.close();
    }
  });
});
