const { readdir, readFile, stat } = require('node:fs/promises');
const path = require('node:path');
const { markEpicInstalls } = require('../external-games');

// Onde o programa da Epic descreve cada jogo instalado. Os arquivos são só lidos.
function getManifestDirectory(env = process.env, platform = process.platform) {
  return platform === 'win32'
    ? path.win32.join(
        env.ProgramData || 'C:\\ProgramData',
        'Epic/EpicGamesLauncher/Data/Manifests',
      )
    : null;
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';

async function readManifest(file) {
  let manifest;
  try {
    manifest = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    // O programa da Epic pode estar gravando ou removendo este arquivo agora.
    if (error.code === 'ENOENT' || error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
  if (
    !isText(manifest?.AppName) ||
    !isText(manifest.InstallLocation) ||
    manifest.bIsIncompleteInstall === true
  ) {
    return null;
  }
  const installPath = path.normalize(manifest.InstallLocation);
  // O arquivo pode continuar lá depois de a pessoa apagar a pasta do jogo.
  if (!(await stat(installPath).catch(() => null))?.isDirectory()) {
    return null;
  }
  return {
    appName: manifest.AppName,
    namespace: manifest.CatalogNamespace,
    catalogItemId: manifest.CatalogItemId,
    installPath,
  };
}

async function readEpicLauncherInstalls(directory = getManifestDirectory()) {
  if (!directory) {
    return new Map();
  }
  const files = await readdir(directory).catch((error) => {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  });
  const manifests = await Promise.all(
    files
      .filter((name) => name.toLowerCase().endsWith('.item'))
      .map((name) => readManifest(path.join(directory, name))),
  );
  return new Map(manifests.filter(Boolean).map((manifest) => [manifest.appName, manifest]));
}

async function refreshEpicLauncherInstalls(database, directory) {
  return markEpicInstalls(database, 'epic', await readEpicLauncherInstalls(directory));
}

// O mesmo endereço dos atalhos que o programa da Epic cria na área de trabalho. Assim valem
// a conta, as atualizações e os saves na nuvem de lá.
async function launchWithEpicLauncher(game, { openLink, directory }) {
  const install = (await readEpicLauncherInstalls(directory)).get(game.external_id);
  if (!install) {
    throw new Error('Este jogo não está mais instalado pelo programa da Epic.');
  }
  const { namespace, catalogItemId, appName } = install;
  const id = isText(namespace) && isText(catalogItemId)
    ? [namespace, catalogItemId, appName].join(':')
    : appName;
  try {
    await openLink(
      `com.epicgames.launcher://apps/${encodeURIComponent(id)}?action=launch&silent=true`,
    );
  } catch (error) {
    throw new Error('Não foi possível abrir o programa da Epic. Confira se ele está instalado.', {
      cause: error,
    });
  }
}

module.exports = { getManifestDirectory, launchWithEpicLauncher, refreshEpicLauncherInstalls };
