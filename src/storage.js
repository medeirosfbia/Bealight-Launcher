const { lstat, readdir, realpath, stat } = require('node:fs/promises');
const path = require('node:path');
const { getDiskSpace, getInstallDirectory } = require('./epic/install-options');
const { getUninstallOptions } = require('./epic/uninstall');
const { readAppSizes } = require('./steam/app-sizes');

const MEASURE_CACHE_MS = 60 * 1000;
const SAME_DISK_TOLERANCE = 1024 ** 3;
const SYSTEM_DIRECTORIES = [
  '/app', '/bin', '/boot', '/etc', '/lib', '/lib64', '/opt', '/proc', '/root', '/run/host',
  '/sbin', '/sys', '/tmp', '/usr', '/var/lib', '/var/opt', '/var/usrlocal',
];

function isInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function isWindowsGameDirectory(directory, home) {
  const { dirname, relative, isAbsolute } = path.win32;
  const contains = (parent, target) => {
    const steps = relative(parent, target);
    return steps === '' || (!steps.startsWith('..') && !isAbsolute(steps));
  };
  const isProgramFolder = /^[a-z]:\\Program Files(?: \(x86\))?$/i.test(directory);
  const isWindows = contains(process.env.SystemRoot || 'C:\\Windows', directory);
  return !(
    contains(directory, home) ||
    dirname(directory).toLowerCase() === home.toLowerCase() ||
    dirname(directory) === directory ||
    isProgramFolder ||
    isWindows
  );
}

// Um atalho pode apontar para um programa solto em /usr/bin ou em Downloads: a pasta dele
// não é do jogo, então o tamanho dela não diria nada.
function isGameDirectory(directory, home, platform = process.platform) {
  if (platform === 'win32') {
    return isWindowsGameDirectory(directory, home);
  }
  if (isInside(home, directory)) {
    return (
      directory !== home &&
      path.dirname(directory) !== home &&
      directory !== path.join(home, '.local/bin')
    );
  }
  return !(
    isInside(directory, home) || SYSTEM_DIRECTORIES.some((system) => isInside(system, directory))
  );
}

async function measureDirectory(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) {
      return 0;
    }
    throw error;
  }
  const sizes = await Promise.all(
    entries.map(async (entry) => {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return measureDirectory(target);
      }
      try {
        const file = await lstat(target);
        return file.blocks ? file.blocks * 512 : file.size;
      } catch {
        // O arquivo pode ter sido removido durante a medição.
        return 0;
      }
    }),
  );
  return sizes.reduce((total, size) => total + size, 0);
}

const measurements = new Map();

function measureCached(directory) {
  const cached = measurements.get(directory);
  if (cached && Date.now() - cached.at < MEASURE_CACHE_MS) {
    return cached.size;
  }
  const size = measureDirectory(directory);
  measurements.set(directory, { at: Date.now(), size });
  size.catch(() => measurements.delete(directory));
  return size;
}

// Pastas que o jogo ocupa: a dele e as que existem só por causa dele, como a do Proton.
async function getGameDirectories(database, home, game) {
  const directories = [{ kind: 'installed', directory: game.install_path }];
  if (game.platform === 'steam') {
    const library = path.resolve(game.install_path, '../..');
    for (const name of ['compatdata', 'shadercache']) {
      directories.push({ kind: 'extra', directory: path.join(library, name, game.external_id) });
    }
  } else if (game.platform === 'epic' && !game.installed_by) {
    const { winePrefix, prefixState } = await getUninstallOptions(database, home, game);
    if (prefixState === 'removable') {
      directories.push({ kind: 'extra', directory: winePrefix });
    }
  }
  return directories;
}

async function findDirectory(directory, home) {
  try {
    const target = await realpath(directory);
    return isGameDirectory(target, home) ? target : null;
  } catch {
    // Um disco externo desconectado ou uma pasta que o jogo não usa.
    return null;
  }
}

// Volumes do mesmo btrfs têm identificadores diferentes, mas dividem o mesmo espaço.
async function findDisk(disks, directory) {
  const { dev } = await stat(directory).catch(() => ({ dev: null }));
  let disk = dev === null ? undefined : disks.find((item) => item.devices.has(dev));
  if (!disk) {
    const space = await getDiskSpace(directory);
    disk = disks.find(
      (item) =>
        item.total === space.total && Math.abs(item.free - space.free) < SAME_DISK_TOLERANCE,
    );
    if (!disk) {
      disk = { ...space, path: directory, games: 0, devices: new Set() };
      disks.push(disk);
    }
    if (dev !== null) {
      disk.devices.add(dev);
    }
  }
  return disk;
}

// Espaço dos discos com jogos e o tamanho de cada jogo. O primeiro disco é o usado para
// instalar. Nos instalados o tamanho é medido; nos outros, é o que a loja informa.
async function getStorage(database, homeDirectory, platform) {
  const home = await realpath(homeDirectory);
  const games = database
    .prepare(
      `SELECT g.id, g.platform, g.external_id, g.title, g.installed, g.installed_by,
              g.install_path, d.download_size, d.disk_size
       FROM games g
       LEFT JOIN epic_game_details d ON d.game_id = g.id
       WHERE g.is_dlc = 0`,
    )
    .all();
  const isInstalled = (game) => game.installed === 1 && Boolean(game.install_path);

  const sizes = {};
  const steamSizes = await readAppSizes(
    homeDirectory,
    games.filter((game) => game.platform === 'steam').map((game) => game.external_id),
    platform,
  );
  for (const game of games) {
    const known =
      game.platform === 'steam'
        ? steamSizes.get(game.external_id)
        : game.disk_size !== null && { download: game.download_size, disk: game.disk_size };
    if (known) {
      sizes[game.id] = { ...known };
    }
  }

  const measured = new Map();
  await Promise.all(
    games.filter(isInstalled).map(async (game) => {
      try {
        for (const { kind, directory } of await getGameDirectories(database, homeDirectory, game)) {
          const target = await findDirectory(directory, home);
          if (target) {
            const size = await measureCached(target);
            measured.set(target, size);
            sizes[game.id] = { ...sizes[game.id], [kind]: (sizes[game.id]?.[kind] ?? 0) + size };
          }
        }
      } catch (error) {
        console.error(`Não foi possível medir ${game.title}.`, error);
      }
    }),
  );

  const disks = [];
  await findDisk(disks, getInstallDirectory(database, homeDirectory));
  const directories = [...measured.keys()];
  for (const [directory, size] of measured) {
    const disk = await findDisk(disks, directory);
    // Uma pasta dentro de outra já medida não conta duas vezes no total.
    if (!directories.some((other) => other !== directory && isInside(other, directory))) {
      disk.games += size;
    }
  }
  return {
    disks: disks.map(({ path: location, free, total, games: used }) => ({
      path: location,
      free,
      total,
      games: Math.min(used, total - free),
    })),
    sizes,
  };
}

module.exports = { getStorage, isGameDirectory, measureDirectory };
