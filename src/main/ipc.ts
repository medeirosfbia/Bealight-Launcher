import type Database from 'better-sqlite3';
import { ipcMain } from 'electron';

export function registerIpcHandlers(database: Database.Database): void {
  ipcMain.handle('library:getStatus', () => {
    const total = database.prepare('SELECT COUNT(*) AS count FROM games').get() as {
      count: number;
    };
    const installed = database
      .prepare('SELECT COUNT(*) AS count FROM games WHERE installed = 1')
      .get() as { count: number };
    const platforms = database
      .prepare(
        `SELECT platform, COUNT(*) AS count
         FROM games
         GROUP BY platform
         ORDER BY platform`,
      )
      .all();
    const lastSync = database
      .prepare(
        `SELECT started_at, status
         FROM sync_runs
         ORDER BY id DESC
         LIMIT 1`,
      )
      .get();

    return {
      total: total.count,
      installed: installed.count,
      platforms,
      lastSync: lastSync ?? null,
    };
  });

  ipcMain.handle('library:listGames', (_event, input: unknown) => {
    if (typeof input !== 'object' || input === null) {
      throw new Error('Parâmetros inválidos');
    }

    const limit = 100;
    return database
      .prepare(
        `SELECT id, platform, external_id, title, cover_url, is_dlc,
                installed, playtime_minutes, favorite
         FROM games
         ORDER BY title COLLATE NOCASE
         LIMIT ?`,
      )
      .all(limit);
  });
}
