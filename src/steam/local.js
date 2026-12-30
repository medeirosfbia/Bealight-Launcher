const { execFileSync } = require('node:child_process');
const { readdir, readFile } = require('node:fs/promises');
const path = require('node:path');

const FULLY_INSTALLED = 4;

// Formato de texto da Valve: chaves e valores entre aspas, com blocos entre { }.
function parseVdf(text) {
  const root = Object.create(null);
  const stack = [root];
  let key = null;
  for (const [token, quoted] of text.matchAll(/"((?:\\.|[^"\\])*)"|[{}]/g)) {
    const current = stack.at(-1);
    if (token === '{') {
      if (key === null) {
        throw new Error('Arquivo da Steam inválido.');
      }
      current[key] = Object.create(null);
      stack.push(current[key]);
      key = null;
    } else if (token === '}') {
      if (stack.length === 1) {
        throw new Error('Arquivo da Steam inválido.');
      }
      stack.pop();
    } else {
      const value = quoted.replace(/\\(.)/g, '$1');
      if (key === null) {
        key = value;
      } else {
        current[key] = value;
        key = null;
      }
    }
  }
  return root;
}

async function readVdf(file) {
  try {
    return parseVdf(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return null;
    }
    throw error;
  }
}

// Linha do "reg query": nome, tipo e valor. A Steam grava o caminho com barras comuns.
function parseSteamPath(output) {
  const [, value] = /^\s*SteamPath\s+REG_SZ\s+(\S.*?)\s*$/im.exec(output) ?? [];
  return value && path.win32.isAbsolute(value) ? path.win32.normalize(value) : null;
}

let registeredSteam;

// Quem instala a Steam em outra pasta só deixa o caminho no registro do Windows.
function findRegisteredSteam() {
  if (registeredSteam === undefined) {
    registeredSteam = null;
    try {
      registeredSteam = parseSteamPath(
        execFileSync(
          path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'),
          ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
          { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
        ),
      );
    } catch {
      // Sem a Steam instalada, a chave não existe.
    }
  }
  return registeredSteam;
}

function getSteamDirectories(home, platform = process.platform) {
  if (platform === 'win32') {
    const standard = path.win32.join(
      process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
      'Steam',
    );
    const registered = process.platform === 'win32' ? findRegisteredSteam() : null;
    return registered && registered.toLowerCase() !== standard.toLowerCase()
      ? [registered, standard]
      : [standard];
  }
  if (platform === 'darwin') {
    return [path.join(home, 'Library/Application Support/Steam')];
  }
  return [
    path.join(home, '.local/share/Steam'),
    path.join(home, '.steam/steam'),
    path.join(home, '.var/app/com.valvesoftware.Steam/.local/share/Steam'),
  ];
}

// Conta usada por último no cliente da Steam deste computador.
async function findLocalAccount(home, platform) {
  let latest = null;
  for (const directory of getSteamDirectories(home, platform)) {
    const users = (await readVdf(path.join(directory, 'config/loginusers.vdf')))?.users ?? {};
    for (const [steamId, user] of Object.entries(users)) {
      const usedAt = Number(user.timestamp ?? user.Timestamp) || 0;
      if (/^\d{17}$/.test(steamId) && (!latest || usedAt > latest.usedAt)) {
        latest = { steamId, name: user.PersonaName || null, usedAt };
      }
    }
  }
  return latest && { steamId: latest.steamId, name: latest.name };
}

async function readInstalledGames(home, platform) {
  const libraries = new Set();
  for (const directory of getSteamDirectories(home, platform)) {
    const folders = await readVdf(path.join(directory, 'steamapps/libraryfolders.vdf'));
    for (const folder of Object.values(folders?.libraryfolders ?? {})) {
      if (typeof folder?.path === 'string') {
        libraries.add(path.join(folder.path, 'steamapps'));
      }
    }
  }

  const installed = new Map();
  for (const library of libraries) {
    let files;
    try {
      files = await readdir(library);
    } catch (error) {
      // Um disco externo desconectado não impede de ler as outras bibliotecas.
      if (error.code === 'ENOENT' || error.code === 'EACCES') {
        continue;
      }
      throw error;
    }
    const manifests = await Promise.all(
      files
        .filter((name) => /^appmanifest_\d+\.acf$/.test(name))
        .map((name) => readVdf(path.join(library, name))),
    );
    for (const app of manifests.map((manifest) => manifest?.AppState)) {
      if (app?.appid && app.installdir && Number(app.StateFlags) & FULLY_INSTALLED) {
        installed.set(app.appid, {
          installPath: path.join(library, 'common', app.installdir),
          owner: app.LastOwner ?? null,
        });
      }
    }
  }
  return installed;
}

const FIRST_STEAM_ID = 76561197960265728n;

function getField(object, name) {
  const key = Object.keys(object ?? {}).find((item) => item.toLowerCase() === name);
  return key === undefined ? undefined : object[key];
}

// Tempo de jogo que o cliente guardou para uma conta. Inclui os jogos da família, que a
// API da Steam não informa.
async function readLocalPlaytime(home, steamId, platform) {
  const found = new Map();
  if (!/^\d{17}$/.test(steamId ?? '')) {
    return found;
  }
  const folder = String(BigInt(steamId) - FIRST_STEAM_ID);
  for (const directory of getSteamDirectories(home, platform)) {
    const config = await readVdf(
      path.join(directory, 'userdata', folder, 'config/localconfig.vdf'),
    );
    const apps = ['userlocalconfigstore', 'software', 'valve', 'steam', 'apps'].reduce(
      getField,
      config,
    );
    for (const [appId, app] of Object.entries(apps ?? {})) {
      const playedAt = Number(app?.LastPlayed);
      if (playedAt > 0) {
        found.set(appId, {
          minutes: Number(app.Playtime) || 0,
          lastPlayedAt: new Date(playedAt * 1000).toISOString(),
        });
      }
    }
  }
  return found;
}

module.exports = {
  findLocalAccount,
  getSteamDirectories,
  parseSteamPath,
  parseVdf,
  readInstalledGames,
  readLocalPlaytime,
};
