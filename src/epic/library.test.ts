import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../database.js');
const { fillPortraitCovers, mapEpicLibrary, syncEpicLibrary } = require('./library.js') as {
  fillPortraitCovers: (
    database: ReturnType<typeof openDatabase>,
    cacheDirectory: string,
  ) => Promise<void>;
  mapEpicLibrary: (available: unknown[], installed: unknown[]) => Array<{
    externalId: string;
    title: string;
    developer: string | null;
    coverUrl: string | null;
    portraitUrl: string | null;
    description: string | null;
    isDlc: boolean;
    installed: number;
    installPath: string | null;
  }>;
  syncEpicLibrary: (
    database: ReturnType<typeof openDatabase>,
    session: { runCommands: (commands: string[][]) => Promise<string[]> },
  ) => Promise<{ added: number; updated: number; total: number }>;
};

const temporaryDirectories: string[] = [];

function createDatabase() {
  const directory = mkdtempSync(path.join(tmpdir(), 'biblioteca-epic-'));
  temporaryDirectories.push(directory);
  return openDatabase(path.join(directory, 'biblioteca.db'));
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    rmSync(temporaryDirectories.pop()!, { recursive: true, force: true });
  }
});

describe('Epic library mapping', () => {
  it('maps owned games, DLC, install state, and available metadata', () => {
    const games = mapEpicLibrary(
      [
        {
          app_name: 'main-game',
          app_title: 'Main game',
          metadata: {
            developer: 'Studio',
            description: 'Game description',
            keyImages: [
              { type: 'DieselGameBox', url: 'https://example.test/low-res.jpg' },
              { type: 'OfferImageWide', url: 'https://example.test/high-res.jpg' },
            ],
          },
          dlcs: [{ app_name: 'addon', app_title: 'Addon' }],
        },
      ],
      [{ app_name: 'main-game', install_path: '/games/main' }],
    );

    expect(games).toEqual([
      {
        externalId: 'main-game',
        title: 'Main game',
        developer: 'Studio',
        coverUrl: 'https://example.test/high-res.jpg',
        portraitUrl: null,
        description: 'Game description',
        isDlc: false,
        installed: 1,
        installPath: '/games/main',
      },
      {
        externalId: 'addon',
        title: 'Addon',
        developer: null,
        coverUrl: null,
        portraitUrl: null,
        description: null,
        isDlc: true,
        installed: 0,
        installPath: null,
      },
    ]);
  });

  it('stores successful syncs and retains previous games after a source failure', async () => {
    const database = createDatabase();
    try {
      const session = {
        runCommands: async () => [
          JSON.stringify([
            {
              app_name: 'epic-game',
              app_title: 'Epic game',
              metadata: {
                description: 'Saved description',
                keyImages: [
                  { type: 'DieselGameBox', url: 'https://example.test/small.jpg' },
                  { type: 'OfferImageWide', url: 'https://example.test/wide.jpg' },
                ],
              },
              dlcs: [],
            },
          ]),
          JSON.stringify([]),
        ],
      };
      await expect(syncEpicLibrary(database, session)).resolves.toEqual({
        added: 1,
        updated: 0,
        total: 1,
      });
      await expect(syncEpicLibrary(database, session)).resolves.toMatchObject({
        added: 0,
        updated: 1,
        total: 1,
      });

      const failedSession = {
        runCommands: async () => {
          throw new Error('Epic indisponível');
        },
      };
      await expect(syncEpicLibrary(database, failedSession)).rejects.toThrow(
        'Epic indisponível',
      );

      expect(
        (database.prepare('SELECT title FROM games WHERE platform = ?').all('epic') as Array<{
          title: string;
        }>).map((game) => game.title),
      ).toEqual(['Epic game']);
      expect(
        database
          .prepare('SELECT cover_url, description FROM games WHERE platform = ?')
          .get('epic'),
      ).toEqual({
        cover_url: 'https://example.test/wide.jpg',
        description: 'Saved description',
      });
      expect(
        (database.prepare('SELECT status FROM sync_runs ORDER BY id').all() as Array<{
          status: string;
        }>).map((run) => run.status),
      ).toEqual(['completed', 'completed', 'failed']);
    } finally {
      database.close();
    }
  });
});

it('fills the missing portrait covers from the cached metadata', async () => {
  const database = createDatabase();
  try {
    const add = database.prepare(
      `INSERT INTO games (platform, external_id, title, created_at, updated_at)
       VALUES ('epic', ?, ?, '', '')`,
    );
    ['tall', 'wide', 'missing', '../evil'].forEach((name) => add.run(name, name));
    const cache = temporaryDirectories.at(-1)!;
    mkdirSync(path.join(cache, 'metadata'));
    const save = (name: string, type: string) =>
      writeFileSync(
        path.join(cache, 'metadata', `${name}.json`),
        JSON.stringify({ metadata: { keyImages: [{ type, url: `https://example.test/${name}` }] } }),
      );
    save('tall', 'DieselGameBoxTall');
    save('wide', 'DieselGameBox');
    await fillPortraitCovers(database, cache);
    expect(
      database.prepare('SELECT external_id FROM games WHERE portrait_url IS NOT NULL').all(),
    ).toEqual([{ external_id: 'tall' }]);
  } finally {
    database.close();
  }
});
