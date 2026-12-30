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

// Jogos da Epic que o Heroic instalou. Os arquivos dele são só lidos, nunca alterados.
async function readHeroicInstalls(home) {
  const found = new Map();
  for (const { kind, directory } of getHeroicSources(home)) {
    let games;
    try {
      games = JSON.parse(
        await readFile(path.join(directory, 'legendaryConfig/legendary/installed.json'), 'utf8'),
      );
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        continue;
      }
      throw error;
    }
    for (const [appName, game] of Object.entries(games ?? {})) {
      const installPath = game?.install_path;
      if (typeof installPath === 'string' && !game.is_dlc && (await exists(installPath))) {
        found.set(appName, { kind, installPath });
      }
    }
  }
  return found;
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
async function launchHeroicGame(appName, home, env = process.env) {
  const install = (await readHeroicInstalls(home)).get(appName);
  if (!install) {
    throw new Error('Este jogo não está mais instalado pelo Heroic.');
  }
  const query = new URLSearchParams({ appName, runner: 'legendary' });
  const args = ['--no-gui', `heroic://launch?${query}`];
  const flatpak = install.kind === 'flatpak';
  const command = await findCommand([flatpak ? 'flatpak' : 'heroic'], env.PATH);
  if (!command) {
    throw new Error('Não foi possível encontrar o Heroic neste computador.');
  }
  await startDetached(command, flatpak ? ['run', FLATPAK_ID, ...args] : args, env);
}

module.exports = { launchHeroicGame, readHeroicInstalls, refreshHeroicInstalls };
