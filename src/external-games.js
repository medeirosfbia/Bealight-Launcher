// Grava os jogos de fora das lojas que outro programa (source) conhece e diz se algo mudou.
// Quem sai de lá fica guardado como não instalado, para não perder favorito e histórico se
// voltar; a biblioteca não mostra jogos externos nesse estado.
function saveExternalGames(database, source, games) {
  const now = new Date().toISOString();
  const upsert = database.prepare(
    `INSERT INTO games (
       platform, external_id, title, cover_url, portrait_url, installed, installed_by,
       install_path, last_played_at, created_at, updated_at
     ) VALUES (
       'external', @id, @title, @coverUrl, @portraitUrl, 1, @source,
       @installPath, @lastPlayedAt, @now, @now
     )
     ON CONFLICT (platform, external_id) DO UPDATE SET
       title = excluded.title,
       cover_url = excluded.cover_url,
       portrait_url = excluded.portrait_url,
       installed = 1,
       installed_by = excluded.installed_by,
       install_path = excluded.install_path,
       last_played_at = excluded.last_played_at,
       updated_at = excluded.updated_at
     WHERE installed IS NOT 1 OR title <> excluded.title
       OR cover_url IS NOT excluded.cover_url OR portrait_url IS NOT excluded.portrait_url
       OR install_path IS NOT excluded.install_path
       OR last_played_at IS NOT excluded.last_played_at`,
  );
  const hide = database.prepare('UPDATE games SET installed = 0, updated_at = ? WHERE id = ?');
  const known = database.prepare(
    `SELECT id, external_id FROM games
     WHERE platform = 'external' AND installed_by = ? AND installed = 1`,
  );
  let changes = 0;
  database.transaction(() => {
    for (const [id, { title, installPath, coverUrl, portraitUrl, lastPlayedAt = null }] of games) {
      changes += upsert.run({
        id, title, installPath, coverUrl, portraitUrl, lastPlayedAt, source, now,
      }).changes;
    }
    for (const game of known.all(source).filter((item) => !games.has(item.external_id))) {
      changes += hide.run(now, game.id).changes;
    }
  })();
  return changes > 0;
}

// Marca os jogos da Epic que outro programa (source) instalou e diz se algo mudou. O que foi
// instalado por este app, ou já é de outro programa, tem preferência.
function markEpicInstalls(database, source, installs) {
  const changed = database
    .prepare(
      `SELECT id, external_id, installed_by, install_path FROM games
       WHERE platform = 'epic' AND is_dlc = 0
         AND (installed_by = ? OR COALESCE(installed, 0) = 0)`,
    )
    .all(source)
    .map((game) => ({ ...game, found: installs.get(game.external_id)?.installPath ?? null }))
    .filter(
      (game) =>
        (game.installed_by === source) !== (game.found !== null) ||
        (game.found !== null && game.found !== game.install_path),
    );
  const update = database.prepare(
    `UPDATE games SET installed = ?, installed_by = ?, install_path = ?, updated_at = ?
     WHERE id = ?`,
  );
  const now = new Date().toISOString();
  database.transaction(() => {
    for (const { id, found } of changed) {
      update.run(found ? 1 : 0, found ? source : null, found, now, id);
    }
  })();
  return changed.length > 0;
}

module.exports = { markEpicInstalls, saveExternalGames };
