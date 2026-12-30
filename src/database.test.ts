import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { getLibraryStatus, listGames, openDatabase, setFavorite, setNote } = require('./database.js');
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

  it('joins every store in one list and separates additional content', () => {
    const database = createDatabase();
    const titles = (filter: object) =>
      listGames(database, filter).map((game: { title: string }) => game.title);
    try {
      database.prepare("UPDATE games SET is_dlc = 1 WHERE external_id = '456'").run();
      expect(titles({ section: 'games' })).toEqual([
        'Epic game',
        'Family game',
        'Installed favorite',
      ]);
      expect(titles({ section: 'games', store: 'epic' })).toEqual(['Epic game']);
      expect(titles({ section: 'dlc' })).toEqual(['100% Orange Juice']);
      expect(() => listGames(database, { store: 'gog' })).toThrow('Filtro de loja inválido');

      const { id } = listGames(database, { store: 'epic' })[0];
      setFavorite(database, id, true);
      expect(titles({ section: 'favorites', store: 'epic' })).toEqual(['Epic game']);
      expect(() => setFavorite(database, '1', true)).toThrow('Jogo inválido');
      expect(getLibraryStatus(database)).toEqual({
        total: 3,
        installed: 1,
        featured: [
          expect.objectContaining({ title: 'Installed favorite', last_launched_at: null }),
        ],
        stores: [
          { id: 'epic', total: 1, installed: 0, lastSync: null },
          { id: 'steam', total: 2, installed: 1, lastSync: null },
          { id: 'external', total: 0, installed: 0, lastSync: null },
        ],
        collections: { favorites: 2, dlc: 1, family: 1, free: 1 },
      });
    } finally {
      database.close();
    }
  });

  it('treats copies from different stores as one game', () => {
    const database = openDatabase(':memory:');
    try {
      const insert = database.prepare(
        `INSERT INTO games (platform, external_id, title, installed, created_at, updated_at)
         VALUES (?, ?, ?, ?, '', '')`,
      );
      insert.run('epic', 'a', 'Twice: Deluxe Edition', 0);
      insert.run('steam', '1', 'Twice', 1);
      insert.run('epic', 'b', 'Once', 0);
      const list = (filter: object) =>
        listGames(database, filter).map((game: any) => `${game.platform}:${game.title}`);

      expect(list({})).toEqual(['epic:Once', 'steam:Twice']);
      expect(list({ store: 'epic' })).toEqual(['epic:Once', 'epic:Twice: Deluxe Edition']);
      expect(list({ search: 'deluxe' })).toEqual(['steam:Twice']);
      expect(list({ installation: 'not-installed' })).toEqual(['epic:Once']);
      expect(list({ installation: 'not-installed', store: 'epic' })).toHaveLength(2);

      const [game] = listGames(database, { store: 'epic', search: 'Twice' });
      expect(game.copies.map((copy: any) => copy.platform)).toEqual(['steam', 'epic']);
      setFavorite(database, game.id, true);
      expect(list({ section: 'favorites' })).toEqual(['steam:Twice']);
      expect(getLibraryStatus(database, 'favorites')).toMatchObject({
        total: 2,
        installed: 1,
        featured: [{ title: 'Twice', platform: 'steam' }],
        collections: { favorites: 1 },
      });
      expect(getLibraryStatus(database).stores[0]).toMatchObject({ id: 'epic', total: 2 });
    } finally {
      database.close();
    }
  });

  it('shares the note between copies and keeps the most recent one', () => {
    const database = openDatabase(':memory:');
    try {
      const insert = database.prepare(
        `INSERT INTO games (platform, external_id, title, note, noted_at, created_at, updated_at)
         VALUES (?, ?, 'Twice', ?, ?, '', '')`,
      );
      insert.run('epic', 'a', 'antiga', '2026-01-01T00:00:00.000Z');
      insert.run('steam', '1', 'recente', '2026-02-01T00:00:00.000Z');
      const read = () => listGames(database, {})[0];
      expect(read().note).toBe('recente');
      expect(read().categories).not.toContain('never-played');

      setNote(database, read().id, '  capítulo 3\n');
      expect(read().copies.map((copy: any) => copy.note)).toEqual(['capítulo 3', 'capítulo 3']);
      expect(setNote(database, read().id, ' ')).toEqual({ note: null, noted_at: null });
      expect(read()).toMatchObject({ note: null, noted_at: null });
      expect(read().categories).toContain('never-played');
      expect(() => setNote(database, read().id, 'a'.repeat(2001))).toThrow('Nota inválida');
    } finally {
      database.close();
    }
  });

  it('chooses the featured games by setting', () => {
    const database = createDatabase();
    try {
      const launched = database
        .prepare('SELECT id, title FROM games WHERE is_dlc = 0 AND installed IS NOT 1 LIMIT 1')
        .get() as { id: number; title: string };
      database
        .prepare('INSERT INTO launch_history (game_id, launched_at) VALUES (?, ?)')
        .run(launched.id, '2026-01-01T00:00:00.000Z');
      const titles = (featured: string) =>
        getLibraryStatus(database, featured).featured.map((game: { title: string }) => game.title);

      expect(titles('recent')).toEqual([launched.title]);
      expect(titles('installed')).toEqual(['Installed favorite']);
      expect(titles('favorites')).toContain('Installed favorite');
      expect(titles('off')).toEqual([]);
      expect(() => titles('toString')).toThrow('Destaque da biblioteca inválido');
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
