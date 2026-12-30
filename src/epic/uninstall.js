const { lstat, readFile, readdir, rm, rmdir } = require('node:fs/promises');
const path = require('node:path');
const { getDefaultPrefix, getInstallOptions, getSharedPrefix } = require('./install-options');

// Tudo o que o Wine, o Proton e o umu criam na raiz de um prefixo. Só estes itens
// são apagados: a pasta escolhida pode guardar outros arquivos da pessoa.
const PREFIX_ENTRIES = [
  '.update-timestamp',
  'config_info',
  'creation_sync_guard',
  'dosdevices',
  'drive_c',
  'gstreamer-1.0',
  'pfx',
  'pfx.lock',
  'shadercache',
  'system.reg',
  'system.reg.old',
  'tracked_files',
  'user.reg',
  'user.reg.old',
  'userdef.reg',
  'userdef.reg.old',
  'version',
  'winetricks.log',
];

async function getStats(target) {
  try {
    return await lstat(target);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return null;
    }
    throw error;
  }
}

function isInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function isPrefixShared(database, home, game, prefix) {
  if (isInside(prefix, getSharedPrefix(home)) || isInside(getSharedPrefix(home), prefix)) {
    return true;
  }
  return database
    .prepare(
      `SELECT g.id, g.title, g.install_path, s.wine_prefix
       FROM games g
       LEFT JOIN epic_game_settings s ON s.game_id = g.id
       WHERE g.id <> ? AND g.platform = 'epic'`,
    )
    .all(game.id)
    .some((other) => {
      const otherPrefix = other.wine_prefix ?? getDefaultPrefix(home, other);
      return (
        isInside(prefix, otherPrefix) ||
        isInside(otherPrefix, prefix) ||
        (other.install_path !== null && isInside(prefix, other.install_path))
      );
    });
}

async function getUninstallOptions(database, home, game) {
  const { winePrefix } = await getInstallOptions(database, home, game);
  const isPrefix =
    (await getStats(winePrefix))?.isDirectory() &&
    (await getStats(path.join(winePrefix, 'drive_c')))?.isDirectory() &&
    (await getStats(path.join(winePrefix, 'system.reg')))?.isFile();
  let prefixState = 'missing';
  if (isPrefix) {
    prefixState = isPrefixShared(database, home, game, winePrefix) ? 'shared' : 'removable';
  }
  return { winePrefix, prefixState };
}

async function removePrefix(prefix) {
  for (const entry of PREFIX_ENTRIES) {
    await rm(path.join(prefix, entry), { recursive: true, force: true });
  }
  try {
    await rmdir(prefix);
    return true;
  } catch (error) {
    if (error.code === 'ENOTEMPTY' || error.code === 'EEXIST') {
      return false;
    }
    throw error;
  }
}

async function isPrefixInUse(prefix) {
  let processes;
  try {
    processes = (await readdir('/proc')).filter((name) => /^\d+$/.test(name));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
  const checks = processes.map(async (pid) => {
    try {
      const environment = await readFile(`/proc/${pid}/environ`, 'utf8');
      const value = environment
        .split('\0')
        .find((variable) => variable.startsWith('WINEPREFIX='))
        ?.slice('WINEPREFIX='.length);
      return Boolean(value) && isInside(prefix, value);
    } catch {
      // Processos de outros usuários ou que acabaram de terminar.
      return false;
    }
  });
  return (await Promise.all(checks)).includes(true);
}

async function uninstallEpicGame(database, session, home, game, choice) {
  if (!game.installed) {
    throw new Error('Este jogo não está instalado.');
  }
  const { winePrefix, prefixState } = await getUninstallOptions(database, home, game);
  const removesPrefix = choice?.removePrefix === true;
  if (removesPrefix && prefixState === 'shared') {
    throw new Error('O prefixo do Wine também é usado por outros jogos e não pode ser removido.');
  }
  if (await isPrefixInUse(winePrefix)) {
    throw new Error('Feche o jogo antes de desinstalá-lo.');
  }

  const result = await session.runGameCommand(
    ['uninstall', game.external_id, '--yes'],
    () => {},
  );
  if (result.cancelled) {
    return { cancelled: true, warnings: [] };
  }

  // O Legendary também remove as DLCs, então vale a lista atualizada dele.
  const installed = new Set(await session.getInstalledAppNames());
  const markUninstalled = database.prepare(
    'UPDATE games SET installed = 0, install_path = NULL, updated_at = ? WHERE id = ?',
  );
  const now = new Date().toISOString();
  for (const row of database
    .prepare("SELECT id, external_id FROM games WHERE platform = 'epic' AND installed = 1")
    .all()) {
    if (!installed.has(row.external_id)) {
      markUninstalled.run(now, row.id);
    }
  }

  const warnings = [];
  if (game.install_path && (await getStats(game.install_path))) {
    warnings.push(`Alguns arquivos não foram removidos de ${game.install_path}.`);
  }
  if (removesPrefix && prefixState === 'removable') {
    try {
      if (!(await removePrefix(winePrefix))) {
        warnings.push(`O prefixo foi removido, mas ${winePrefix} contém outros arquivos.`);
      }
    } catch (error) {
      console.error('Não foi possível remover o prefixo do Wine.', error);
      warnings.push(`Não foi possível remover todo o prefixo em ${winePrefix}.`);
    }
  }
  if (choice?.removeSettings === true) {
    database.prepare('DELETE FROM epic_game_settings WHERE game_id = ?').run(game.id);
  }
  return { cancelled: false, warnings };
}

module.exports = {
  getUninstallOptions,
  uninstallEpicGame,
};
