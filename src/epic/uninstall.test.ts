import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../database.js');
const { getUninstallOptions, uninstallEpicGame } = require('./uninstall.js');

let home: string;
let prefix: string;
let database: ReturnType<typeof openDatabase>;
const everything = { removePrefix: true, removeSettings: true };

function getGame() {
  return database.prepare('SELECT * FROM games WHERE id = 1').get();
}

function createSession(installed: string[] = []) {
  return {
    runGameCommand: vi.fn(async () => ({ cancelled: false })),
    getInstalledAppNames: async () => installed,
  };
}

function usePrefix(gameId: number, winePrefix: string) {
  database
    .prepare(
      `INSERT INTO epic_game_settings (game_id, wine_prefix, proton_path) VALUES (?, ?, '')`,
    )
    .run(gameId, winePrefix);
}

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'biblioteca-uninstall-'));
  prefix = path.join(home, 'prefix');
  mkdirSync(path.join(prefix, 'drive_c'), { recursive: true });
  mkdirSync(path.join(prefix, 'dosdevices'));
  mkdirSync(path.join(home, 'documents'));
  writeFileSync(path.join(home, 'documents/keep.txt'), '');
  symlinkSync(path.join(home, 'documents'), path.join(prefix, 'dosdevices/z:'));
  writeFileSync(path.join(prefix, 'system.reg'), '');
  database = openDatabase(path.join(home, 'biblioteca.db'));
  const insert = database.prepare(
    `INSERT INTO games (id, platform, external_id, title, installed, install_path, created_at, updated_at)
     VALUES (?, 'epic', ?, ?, 1, ?, '', '')`,
  );
  insert.run(1, 'app', 'Game', path.join(home, 'Games/Game'));
  insert.run(2, 'dlc', 'Game DLC', null);
  insert.run(3, 'other', 'Other', path.join(home, 'Games/Other'));
});

afterEach(() => {
  database.close();
  rmSync(home, { recursive: true, force: true });
});

describe.skipIf(process.platform === 'win32')('Epic uninstall', () => {
  it('never touches games installed by another program', async () => {
    database.prepare("UPDATE games SET installed_by = 'heroic' WHERE id IN (1, 3)").run();
    const session = createSession();
    await expect(
      uninstallEpicGame(
        database,
        session,
        home,
        { ...getGame(), installed_by: 'heroic' },
        { removePrefix: true },
      ),
    ).rejects.toThrow('outro programa');
    expect(session.runGameCommand).not.toHaveBeenCalled();
    expect(existsSync(path.join(prefix, 'system.reg'))).toBe(true);
  });

  it('keeps the prefix and settings unless asked, and updates removed DLC', async () => {
    usePrefix(1, prefix);
    const session = createSession(['other']);
    await expect(uninstallEpicGame(database, session, home, getGame(), {})).resolves.toEqual({
      cancelled: false,
      warnings: [],
    });
    expect(session.runGameCommand).toHaveBeenCalledWith(
      ['uninstall', 'app', '--yes'],
      expect.any(Function),
    );
    expect(existsSync(path.join(prefix, 'system.reg'))).toBe(true);
    expect(database.prepare('SELECT COUNT(*) AS n FROM epic_game_settings').get().n).toBe(1);
    expect(database.prepare('SELECT id FROM games WHERE installed = 1').all()).toEqual([{ id: 3 }]);
  });

  it('removes only Wine files and never follows links out of the prefix', async () => {
    usePrefix(1, prefix);
    writeFileSync(path.join(prefix, 'personal.txt'), '');
    const result = await uninstallEpicGame(database, createSession(), home, getGame(), everything);
    expect(result.warnings.join()).toContain('contém outros arquivos');
    expect(existsSync(path.join(prefix, 'drive_c'))).toBe(false);
    expect(existsSync(path.join(prefix, 'personal.txt'))).toBe(true);
    expect(existsSync(path.join(home, 'documents/keep.txt'))).toBe(true);
    expect(database.prepare('SELECT COUNT(*) AS n FROM epic_game_settings').get().n).toBe(0);
  });

  it('refuses to remove a prefix used by another game before uninstalling', async () => {
    usePrefix(1, prefix);
    usePrefix(3, prefix);
    await expect(getUninstallOptions(database, home, getGame())).resolves.toMatchObject({
      prefixState: 'shared',
    });
    const session = createSession();
    await expect(
      uninstallEpicGame(database, session, home, getGame(), everything),
    ).rejects.toThrow('outros jogos');
    expect(session.runGameCommand).not.toHaveBeenCalled();
    expect(existsSync(path.join(prefix, 'system.reg'))).toBe(true);
  });

  it('keeps everything when Legendary fails', async () => {
    usePrefix(1, prefix);
    const session = createSession(['app']);
    session.runGameCommand.mockRejectedValue(new Error('falhou'));
    await expect(
      uninstallEpicGame(database, session, home, getGame(), everything),
    ).rejects.toThrow('falhou');
    expect(existsSync(path.join(prefix, 'system.reg'))).toBe(true);
    expect(getGame().installed).toBe(1);
  });
});
