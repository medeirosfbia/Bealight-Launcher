import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from './database';

const temporaryDirectories: string[] = [];

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    rmSync(temporaryDirectories.pop()!, { recursive: true, force: true });
  }
});

describe('database migrations', () => {
  it('creates the initial schema once and preserves it on reopen', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'biblioteca-jogos-'));
    temporaryDirectories.push(directory);
    const databasePath = path.join(directory, 'biblioteca.db');

    const firstDatabase = openDatabase(databasePath);
    const initialVersion = firstDatabase
      .prepare('SELECT COUNT(*) AS count FROM schema_migrations')
      .get() as { count: number };
    firstDatabase.close();

    const secondDatabase = openDatabase(databasePath);
    const finalVersion = secondDatabase
      .prepare('SELECT COUNT(*) AS count FROM schema_migrations')
      .get() as { count: number };
    const tables = secondDatabase
      .prepare(
        `SELECT name
         FROM sqlite_master
         WHERE type = 'table'
         ORDER BY name`,
      )
      .all() as Array<{ name: string }>;
    secondDatabase.close();

    expect(initialVersion.count).toBe(1);
    expect(finalVersion.count).toBe(1);
    expect(tables.map((table) => table.name)).toEqual(
      expect.arrayContaining([
        'games',
        'access_records',
        'sync_runs',
        'sync_events',
        'settings',
        'launch_history',
      ]),
    );
  });
});
