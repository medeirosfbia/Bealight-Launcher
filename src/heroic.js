const { access, readFile } = require('node:fs/promises');
const path = require('node:path');
const { findCommand, startDetached } = require('./external-launcher');

const FLATPAK_ID = 'com.heroicgameslauncher.hgl';

function getHeroicSources(home) {
  return [
    { kind: 'native', directory: path.join(home, '.config/heroic') },
    { kind: 'flatpak', directory: path.join(home, '.var/app', FLATPAK_ID, 'config/heroic') },
  ];
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return null;
    }
    throw error;
  }
}

// Jogos da Epic que o Heroic instalou. Os arquivos dele são só lidos, nunca alterados.
async function readHeroicInstalls(home) {
  const found = new Map();
  for (const { kind, directory } of getHeroicSources(home)) {
    const games = await readJson(path.join(directory, 'legendaryConfig/legendary/installed.json'));
    for (const [appName, game] of Object.entries(games ?? {})) {
      const installPath = game?.install_path;
      if (typeof installPath === 'string' && !game.is_dlc && (await exists(installPath))) {
        found.set(appName, { kind, installPath });
      }
    }
  }
  return found;
}

function getImageUrl(value) {
  return typeof value === 'string' && value.startsWith('https://') ? value : null;
}

// Jogos que a pessoa adicionou manualmente ao Heroic, fora de qualquer loja.
async function readHeroicSideloads(home) {
  const found = new Map();
  for (const { kind, directory } of getHeroicSources(home)) {
    const library = await readJson(path.join(directory, 'sideload_apps/library.json'));
    for (const game of Array.isArray(library?.games) ? library.games : []) {
      const executable = game?.install?.executable;
      if (
        typeof game?.app_name === 'string' &&
        typeof game.title === 'string' &&
        game.is_installed &&
        typeof executable === 'string' &&
        (await exists(executable))
      ) {
        found.set(game.app_name, {
          kind,
          title: game.title,
          installPath: path.dirname(executable),
          coverUrl: getImageUrl(game.art_cover),
          portraitUrl: getImageUrl(game.art_square),
        });
      }
    }
  }
  return found;
}

// Quem sai do Heroic fica guardado como não instalado, para não perder favorito e histórico
// se voltar; a biblioteca não mostra jogos externos nesse estado.
async function refreshHeroicSideloads(database, home) {
  const games = await readHeroicSideloads(home);
  const now = new Date().toISOString();
  const upsert = database.prepare(
    `INSERT INTO games (
       platform, external_id, title, cover_url, portrait_url, installed, installed_by,
       install_path, created_at, updated_at
     ) VALUES (
       'external', @appName, @title, @coverUrl, @portraitUrl, 1, 'heroic', @installPath, @now, @now
     )
     ON CONFLICT (platform, external_id) DO UPDATE SET
       title = excluded.title,
       cover_url = excluded.cover_url,
       portrait_url = excluded.portrait_url,
       installed = 1,
       installed_by = 'heroic',
       install_path = excluded.install_path,
       updated_at = excluded.updated_at
     WHERE installed IS NOT 1 OR title <> excluded.title
       OR cover_url IS NOT excluded.cover_url OR portrait_url IS NOT excluded.portrait_url
       OR install_path IS NOT excluded.install_path`,
  );
  const hide = database.prepare('UPDATE games SET installed = 0, updated_at = ? WHERE id = ?');
  let changes = 0;
  database.transaction(() => {
    for (const [appName, { kind: _kind, ...game }] of games) {
      changes += upsert.run({ appName, ...game, now }).changes;
    }
    const known = database
      .prepare(
        `SELECT id, external_id FROM games
         WHERE platform = 'external' AND installed_by = 'heroic' AND installed = 1`,
      )
      .all();
    for (const game of known.filter((item) => !games.has(item.external_id))) {
      changes += hide.run(now, game.id).changes;
    }
  })();
  return changes > 0;
}

// Marca na biblioteca o que está instalado pelo Heroic e diz se algo mudou. O que foi
// instalado por este app tem preferência.
async function refreshHeroicInstalls(database, home) {
  const installs = await readHeroicInstalls(home);
  const changed = database
    .prepare(
      `SELECT id, external_id, installed_by, install_path FROM games
       WHERE platform = 'epic' AND is_dlc = 0
         AND (installed_by = 'heroic' OR COALESCE(installed, 0) = 0)`,
    )
    .all()
    .map((game) => ({ ...game, found: installs.get(game.external_id)?.installPath ?? null }))
    .filter(
      (game) =>
        (game.installed_by === 'heroic') !== (game.found !== null) ||
        (game.found !== null && game.found !== game.install_path),
    );
  const update = database.prepare(
    `UPDATE games SET installed = ?, installed_by = ?, install_path = ?, updated_at = ?
     WHERE id = ?`,
  );
  const now = new Date().toISOString();
  database.transaction(() => {
    for (const { id, found } of changed) {
      update.run(found ? 1 : 0, found ? 'heroic' : null, found, now, id);
    }
  })();
  return changed.length > 0;
}

// Pede ao Heroic que abra o jogo sem mostrar a janela dele, como fazem os atalhos que
// ele cria. Assim valem o prefixo, as configurações e os saves de lá.
async function launchHeroicGame(game, home, env = process.env) {
  const external = game.platform === 'external';
  const appName = game.external_id;
  const installs = await (external ? readHeroicSideloads(home) : readHeroicInstalls(home));
  const install = installs.get(appName);
  if (!install) {
    throw new Error('Este jogo não está mais instalado pelo Heroic.');
  }
  const query = new URLSearchParams({ appName, runner: external ? 'sideload' : 'legendary' });
  const args = ['--no-gui', `heroic://launch?${query}`];
  const flatpak = install.kind === 'flatpak';
  const command = await findCommand([flatpak ? 'flatpak' : 'heroic'], env.PATH);
  if (!command) {
    throw new Error('Não foi possível encontrar o Heroic neste computador.');
  }
  await startDetached(command, flatpak ? ['run', FLATPAK_ID, ...args] : args, env);
}

module.exports = { launchHeroicGame, refreshHeroicInstalls, refreshHeroicSideloads };
