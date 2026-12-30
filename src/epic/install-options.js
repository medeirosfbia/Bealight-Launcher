const { constants } = require('node:fs');
const { access, mkdir, readFile, readdir, statfs } = require('node:fs/promises');
const path = require('node:path');

const INSTALL_DIRECTORY_SETTING = 'epic.installDirectory';

async function readDirectory(directory) {
  try {
    return await readdir(directory);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) {
      return [];
    }
    throw error;
  }
}

async function isAccessible(target, mode = constants.F_OK) {
  try {
    await access(target, mode);
    return true;
  } catch {
    return false;
  }
}

async function listProtonVersions(home) {
  const steam = path.join(home, '.local/share/Steam');
  let libraries = [steam];
  try {
    const config = await readFile(path.join(steam, 'steamapps/libraryfolders.vdf'), 'utf8');
    libraries = libraries.concat(
      [...config.matchAll(/"path"\s+"([^"]+)"/g)].map((match) => match[1]),
    );
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }

  const heroicTools = 'heroic/tools/proton';
  const sources = [
    { directory: path.join(steam, 'compatibilitytools.d'), label: 'Steam' },
    { directory: path.join(home, '.config', heroicTools), label: 'Heroic' },
    {
      directory: path.join(home, '.var/app/com.heroicgameslauncher.hgl/config', heroicTools),
      label: 'Heroic',
    },
    ...[...new Set(libraries)].map((library) => ({
      directory: path.join(library, 'steamapps/common'),
      label: 'Steam',
      onlyProton: true,
    })),
  ];

  const versions = [];
  for (const { directory, label, onlyProton } of sources) {
    const names = (await readDirectory(directory))
      .filter((name) => !onlyProton || name.startsWith('Proton'))
      .sort((left, right) => right.localeCompare(left, 'en', { numeric: true }));
    for (const name of names) {
      const protonPath = path.join(directory, name);
      if (await isAccessible(path.join(protonPath, 'proton'), constants.X_OK)) {
        versions.push({ path: protonPath, name: `${name} (${label})` });
      }
    }
  }
  return versions;
}

// O umu recomenda versões GE; na falta delas, usa a versão numerada mais recente
// do Proton. Uma string vazia deixa o umu baixar a versão padrão dele.
function chooseDefaultProton(versions) {
  const byName = (pattern) =>
    versions.find((version) => pattern.test(path.basename(version.path)));
  return (byName(/^GE-Proton/) ?? byName(/^Proton \d/) ?? versions[0])?.path ?? '';
}

async function findUmu(searchPath = process.env.PATH ?? '') {
  for (const directory of searchPath.split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(directory, 'umu-run');
    if (await isAccessible(candidate, constants.X_OK)) {
      return candidate;
    }
  }
  return null;
}

async function getDiskSpace(directory) {
  let current = directory;
  for (;;) {
    try {
      const disk = await statfs(current);
      return { free: disk.bavail * disk.bsize, total: disk.blocks * disk.bsize };
    } catch (error) {
      // A pasta escolhida pode ainda não existir; vale o disco da pasta acima.
      if (error.code !== 'ENOENT' || path.dirname(current) === current) {
        throw error;
      }
      current = path.dirname(current);
    }
  }
}

function assertDirectoryPath(value) {
  if (
    typeof value !== 'string' ||
    value.length > 4096 ||
    !path.isAbsolute(value) ||
    /[\0\r\n]/.test(value)
  ) {
    throw new TypeError('A pasta escolhida é inválida.');
  }
  return path.normalize(value);
}

function getInstallDirectory(database, home) {
  const saved = database
    .prepare('SELECT value_json FROM settings WHERE key = ?')
    .get(INSTALL_DIRECTORY_SETTING);
  return saved ? JSON.parse(saved.value_json) : path.join(home, 'Games');
}

function saveInstallDirectory(database, directory) {
  database
    .prepare(
      `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET
         value_json = excluded.value_json, updated_at = excluded.updated_at`,
    )
    .run(
      INSTALL_DIRECTORY_SETTING,
      JSON.stringify(assertDirectoryPath(directory)),
      new Date().toISOString(),
    );
}

function getDefaultPrefix(home, game) {
  const folder =
    game.title
      .replace(/[^\p{L}\p{N} ._-]/gu, '')
      .replace(/^[. ]+|[. ]+$/g, '')
      .slice(0, 100) || String(game.id);
  return path.join(home, 'Games', 'Prefixes', folder);
}

function getSharedPrefix(home) {
  return path.join(home, 'Games', 'Prefixes', 'Compartilhado');
}

async function getInstallOptions(database, home, game, platform = process.platform) {
  if (platform !== 'linux') {
    // Fora do Linux o jogo roda direto no sistema, sem Wine.
    return { installDirectory: getInstallDirectory(database, home), usesWine: false };
  }
  const saved = database
    .prepare('SELECT wine_prefix, proton_path FROM epic_game_settings WHERE game_id = ?')
    .get(game.id);
  const protonVersions = await listProtonVersions(home);
  const savedProtonExists =
    saved?.proton_path === '' ||
    protonVersions.some((version) => version.path === saved?.proton_path);
  const defaultPrefix = getDefaultPrefix(home, game);
  return {
    installDirectory: getInstallDirectory(database, home),
    usesWine: true,
    winePrefix: saved?.wine_prefix ?? defaultPrefix,
    defaultPrefix,
    sharedPrefix: getSharedPrefix(home),
    protonPath: savedProtonExists ? saved.proton_path : chooseDefaultProton(protonVersions),
    protonVersions,
    umuAvailable: (await findUmu()) !== null,
  };
}

async function saveGameSettings(database, home, game, input, platform = process.platform) {
  if (platform !== 'linux') {
    return;
  }
  const winePrefix = assertDirectoryPath(input?.winePrefix);
  const protonPath = input?.protonPath;
  if (
    protonPath !== '' &&
    !(await listProtonVersions(home)).some((version) => version.path === protonPath)
  ) {
    throw new TypeError('A versão do Proton escolhida não está instalada.');
  }
  database
    .prepare(
      `INSERT INTO epic_game_settings (game_id, wine_prefix, proton_path) VALUES (?, ?, ?)
       ON CONFLICT (game_id) DO UPDATE SET
         wine_prefix = excluded.wine_prefix, proton_path = excluded.proton_path`,
    )
    .run(game.id, winePrefix, protonPath);
}

// A lista do umu liga o código da Epic ao identificador usado pelas correções do
// Proton. As versões GE e UMU trazem uma cópia dela.
async function findUmuId(appName, protonPath, protonVersions) {
  const candidates = [protonPath, ...protonVersions.map((version) => version.path)];
  for (const candidate of new Set(candidates.filter(Boolean))) {
    let list;
    try {
      list = await readFile(path.join(candidate, 'protonfixes', 'umu-database.csv'), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        continue;
      }
      throw error;
    }
    const match = [...list.matchAll(/,egs,([^,\r\n]+),(umu-[\w.-]+)/gi)].find(
      ([, codename]) => codename.trim().toLowerCase() === appName.toLowerCase(),
    );
    if (match) {
      return match[2];
    }
  }
  return 'umu-default';
}

async function getLaunchCommand(database, home, game, platform = process.platform) {
  const args = ['launch', game.external_id, '--json'];
  if (platform !== 'linux') {
    return { args, env: {} };
  }
  if (!(await findUmu())) {
    throw new Error('Instale o umu-launcher (umu-run) para jogar títulos de Windows no Linux.');
  }
  const { winePrefix, protonPath, protonVersions } = await getInstallOptions(
    database,
    home,
    game,
  );
  await mkdir(winePrefix, { recursive: true });
  return {
    args: [...args, '--no-wine', '--wrapper', 'umu-run'],
    env: {
      WINEPREFIX: winePrefix,
      GAMEID: await findUmuId(game.external_id, protonPath, protonVersions),
      STORE: 'egs',
      ...(protonPath ? { PROTONPATH: protonPath } : {}),
    },
  };
}

module.exports = {
  assertDirectoryPath,
  getDefaultPrefix,
  getDiskSpace,
  getInstallDirectory,
  getInstallOptions,
  getLaunchCommand,
  getSharedPrefix,
  saveGameSettings,
  saveInstallDirectory,
};
