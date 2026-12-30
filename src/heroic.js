const { access, readFile } = require('node:fs/promises');
const path = require('node:path');
const { saveExternalGames } = require('./external-games');
const { findCommand, startDetached } = require('./external-launcher');

const FLATPAK_ID = 'com.heroicgameslauncher.hgl';

function getHeroicSources(home) {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return [{ kind: 'native', directory: path.join(appData, 'heroic') }];
  }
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

// Tempo de jogo que o Heroic registrou, de jogos da Epic e dos adicionados manualmente.
async function readHeroicPlaytime(home) {
  const found = new Map();
  for (const { directory } of getHeroicSources(home)) {
    const games = await readJson(path.join(directory, 'store/timestamp.json'));
    for (const [appName, times] of Object.entries(games ?? {})) {
      const lastPlayedAt = Date.parse(times?.lastPlayed);
      if (Number.isSafeInteger(times?.totalPlayed) && !Number.isNaN(lastPlayedAt)) {
        found.set(appName, {
          minutes: times.totalPlayed,
          lastPlayedAt: new Date(lastPlayedAt).toISOString(),
        });
      }
    }
  }
  return found;
}

async function refreshHeroicPlaytime(database, home) {
  const update = database.prepare(
    `UPDATE games SET playtime_minutes = @minutes, last_played_at = @lastPlayedAt
     WHERE external_id = @appName
       AND (platform = 'epic' OR (platform = 'external' AND installed_by = 'heroic'))
       AND (playtime_minutes IS NOT @minutes OR last_played_at IS NOT @lastPlayedAt)`,
  );
  const playtime = await readHeroicPlaytime(home);
  let changes = 0;
  database.transaction(() => {
    for (const [appName, times] of playtime) {
      changes += update.run({ appName, ...times }).changes;
    }
  })();
  return changes > 0;
}

function getImageUrl(value) {
  return typeof value === 'string' && value.startsWith('https://') ? value : null;
}

// Jogos que a pessoa adicionou manualmente ao Heroic, fora de qualquer loja.
async function readHeroicSideloads(home) {
  const found = new Map();
  const playtime = await readHeroicPlaytime(home);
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
          executable,
          installPath: path.dirname(executable),
          coverUrl: getImageUrl(game.art_cover),
          portraitUrl: getImageUrl(game.art_square),
          lastPlayedAt: playtime.get(game.app_name)?.lastPlayedAt ?? null,
        });
      }
    }
  }
  return found;
}

async function refreshHeroicSideloads(database, home) {
  return saveExternalGames(database, 'heroic', await readHeroicSideloads(home));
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

// O instalador do Heroic no Windows usa a pasta de programas, da máquina ou do usuário.
async function findWindowsHeroic(env) {
  const folders = [
    env.ProgramFiles,
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'),
  ].filter(Boolean);
  for (const folder of folders) {
    const file = path.join(folder, 'Heroic', 'Heroic.exe');
    if (await exists(file)) {
      return file;
    }
  }
  return null;
}

// Pede ao Heroic que abra o jogo sem mostrar a janela dele, como fazem os atalhos que
// ele cria. Assim valem o prefixo, as configurações e os saves de lá.
async function launchHeroicGame(game, home, { openLink, env = process.env }) {
  const external = game.platform === 'external';
  const appName = game.external_id;
  const installs = await (external ? readHeroicSideloads(home) : readHeroicInstalls(home));
  const install = installs.get(appName);
  if (!install) {
    throw new Error('Este jogo não está mais instalado pelo Heroic.');
  }
  const query = new URLSearchParams({ appName, runner: external ? 'sideload' : 'legendary' });
  const link = `heroic://launch?${query}`;
  const args = ['--no-gui', link];
  if (process.platform === 'win32') {
    const program = await findWindowsHeroic(env);
    // Instalado em outra pasta, ele ainda atende ao endereço, mas mostra a janela.
    await (program ? startDetached(program, args, env) : openLink(link));
    return;
  }
  const flatpak = install.kind === 'flatpak';
  const command = await findCommand([flatpak ? 'flatpak' : 'heroic'], env.PATH);
  if (!command) {
    throw new Error('Não foi possível encontrar o Heroic neste computador.');
  }
  await startDetached(command, flatpak ? ['run', FLATPAK_ID, ...args] : args, env);
}

module.exports = {
  launchHeroicGame,
  readHeroicSideloads,
  refreshHeroicInstalls,
  refreshHeroicPlaytime,
  refreshHeroicSideloads,
};
