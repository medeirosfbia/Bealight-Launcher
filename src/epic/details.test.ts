import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../database.js');
const { getEpicGameDetails, getEpicGameSize, toPlainText } = require('./details.js');

const game = { id: 1, external_id: 'app' };
let directory: string;
let database: ReturnType<typeof openDatabase>;

function writeMetadata(version = '1.0') {
  writeFileSync(
    path.join(directory, 'metadata', 'app.json'),
    JSON.stringify({
      app_title: 'Game',
      asset_infos: { Windows: { build_version: version } },
      achievements: { total_achievements: 12 },
      metadata: {
        namespace: 'ns',
        title: 'Game',
        description: 'Game',
        customAttributes: {
          CanRunOffline: { value: 'true' },
          CloudSaveFolder: { value: '{AppData}' },
        },
      },
    }),
  );
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'biblioteca-details-'));
  mkdirSync(path.join(directory, 'metadata'));
  writeMetadata();
  database = openDatabase(path.join(directory, 'biblioteca.db'));
  database
    .prepare(
      `INSERT INTO games (id, platform, external_id, title, created_at, updated_at)
       VALUES (1, 'epic', 'app', 'Game', '', '')`,
    )
    .run();
});

afterEach(() => {
  database.close();
  rmSync(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('Epic game details', () => {
  it('keeps local details when the store is unavailable, then caches store data', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const offline = async () => {
      throw new Error('offline');
    };
    await expect(getEpicGameDetails(database, directory, game, offline)).resolves.toMatchObject({
      description: null,
      achievements: 12,
      cloudSaves: true,
      offline: true,
      version: '1.0',
      requirements: [],
    });

    const store = vi.fn(async (url: string) =>
      Response.json(
        url.endsWith('productmapping')
          ? { ns: 'game-slug' }
          : {
              pages: [
                { type: 'addon', data: { about: { description: 'DLC' } } },
                {
                  type: 'productHome',
                  data: {
                    about: { description: '# Sobre\n**Descrição**' },
                    meta: { releaseDate: '2020-01-02T00:00:00.000Z', tags: ['ACTION'] },
                    requirements: {
                      systems: [
                        {
                          systemType: 'Windows',
                          details: [{ title: 'Memória', minimum: '8 GB' }, { title: 'Vazio' }],
                        },
                      ],
                    },
                  },
                },
              ],
            },
      ),
    );
    const expected = {
      description: 'Sobre\nDescrição',
      tags: ['ACTION'],
      requirements: [{ title: 'Memória', minimum: '8 GB', recommended: null }],
    };
    await expect(getEpicGameDetails(database, directory, game, store)).resolves.toMatchObject(
      expected,
    );
    await expect(getEpicGameDetails(database, directory, game, store)).resolves.toMatchObject(
      expected,
    );
    expect(store).toHaveBeenCalledTimes(2);
  });

  it('asks Legendary for the size once per game version', async () => {
    const run = vi.fn(async () =>
      JSON.stringify({ manifest: { download_size: 100, disk_size: 200 } }),
    );
    const session = { cacheDirectory: directory, run };
    const size = { downloadSize: 100, diskSize: 200 };
    await expect(getEpicGameSize(database, session, game)).resolves.toEqual(size);
    await expect(getEpicGameSize(database, session, game)).resolves.toEqual(size);
    expect(run).toHaveBeenCalledTimes(1);
    writeMetadata('1.1');
    await getEpicGameSize(database, session, game);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('turns store markup into plain text', () => {
    expect(toPlainText('<!--text-->\n## Título\n![x](y)<b>Um</b> [link](z)\n* item')).toBe(
      'Título\nUm link\n• item',
    );
  });
});
