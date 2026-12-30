const { access, readdir, readFile, realpath, stat } = require('node:fs/promises');
const path = require('node:path');
const { saveExternalGames } = require('../external-games');
const { readHeroicSideloads } = require('../heroic');
const { findLocalAccount, getSteamDirectories } = require('./local');

const COVER_SCHEME = 'bealight-cover';
const COVER_FILE = /^\d{1,10}(?:p|_hero)?\.(?:png|jpg|jpeg|webp)$/;
const FIRST_STEAM_ID = 76561197960265728n;

// Versão binária do formato da Valve: um byte de tipo, o nome e o valor.
function parseBinaryVdf(data) {
  let offset = 0;
  const readText = () => {
    const end = data.indexOf(0, offset);
    if (end === -1) {
      throw new Error('Arquivo de atalhos da Steam inválido.');
    }
    const text = data.toString('utf8', offset, end);
    offset = end + 1;
    return text;
  };
  const readMap = () => {
    const map = Object.create(null);
    while (offset < data.length) {
      const type = data[offset];
      offset += 1;
      if (type === 8) {
        break;
      }
      // A Steam já mudou maiúsculas e minúsculas destes nomes entre versões.
      const key = readText().toLowerCase();
      if (type === 0) {
        map[key] = readMap();
      } else if (type === 1) {
        map[key] = readText();
      } else if (type === 2) {
        map[key] = data.readUInt32LE(offset);
        offset += 4;
      } else {
        throw new Error('Arquivo de atalhos da Steam inválido.');
      }
    }
    return map;
  };
  return readMap();
}

async function readOptional(read, fallback) {
  try {
    return await read();
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return fallback;
    }
    throw error;
  }
}

async function getCovers(gridDirectory, userId, appId, files) {
  const find = async (suffix) => {
    const name = files.find(
      (file) => COVER_FILE.test(file) && path.parse(file).name === `${appId}${suffix}`,
    );
    if (!name) {
      return null;
    }
    // A data faz uma capa trocada na Steam aparecer aqui.
    const { mtimeMs } = await stat(path.join(gridDirectory, name));
    return `${COVER_SCHEME}://steam/${userId}/${name}?v=${Math.trunc(mtimeMs)}`;
  };
  const [portraitUrl, hero, wide] = await Promise.all([find('p'), find('_hero'), find('')]);
  return { portraitUrl, coverUrl: hero ?? wide };
}

// Jogos de fora da Steam que a pessoa adicionou a ela. O arquivo é só lido.
async function readSteamShortcuts(home, platform) {
  const found = new Map();
  const account = await findLocalAccount(home, platform);
  if (!account) {
    return found;
  }
  const userId = String(BigInt(account.steamId) - FIRST_STEAM_ID);
  for (const directory of getSteamDirectories(home, platform)) {
    const config = path.join(directory, 'userdata', userId, 'config');
    const data = await readOptional(() => readFile(path.join(config, 'shortcuts.vdf')), null);
    if (!data) {
      continue;
    }
    const grid = path.join(config, 'grid');
    const files = await readOptional(() => readdir(grid), []);
    for (const shortcut of Object.values(parseBinaryVdf(data).shortcuts ?? {})) {
      const { appid, appname, exe, ishidden, lastplaytime } = shortcut;
      const executable = typeof exe === 'string' ? exe.replace(/^"(.*)"$/, '$1') : '';
      if (!appid || !appname || ishidden || !path.isAbsolute(executable)) {
        continue;
      }
      if (!(await readOptional(() => access(executable).then(() => true), false))) {
        continue;
      }
      found.set(String(appid), {
        // Sem um nome escolhido, a Steam usa o do arquivo.
        title: appname.replace(/\.exe$/i, ''),
        executable,
        installPath: path.dirname(executable),
        lastPlayedAt: lastplaytime ? new Date(lastplaytime * 1000).toISOString() : null,
        ...(await getCovers(grid, userId, appid, files)),
      });
    }
  }
  return found;
}

async function refreshSteamShortcuts(database, home) {
  const [shortcuts, sideloads] = await Promise.all([
    readSteamShortcuts(home),
    readHeroicSideloads(home),
  ]);
  // O mesmo jogo adicionado nos dois lugares aparece uma vez, pelo Heroic.
  const inHeroic = new Set(
    await Promise.all([...sideloads.values()].map((game) => realpath(game.executable))),
  );
  for (const [id, { executable }] of shortcuts) {
    if (inHeroic.has(await realpath(executable))) {
      shortcuts.delete(id);
    }
  }
  return saveExternalGames(database, 'steam', shortcuts);
}

// Atalhos usam um número de 64 bits, formado pelo do atalho e por uma marca fixa.
function getShortcutUrl(appId) {
  if (!/^[1-9]\d{0,9}$/.test(appId)) {
    throw new TypeError('Atalho da Steam inválido.');
  }
  return `steam://rungameid/${(BigInt(appId) << 32n) | 0x02000000n}`;
}

// Só libera imagens da pasta de capas da Steam, nunca outro arquivo.
function getCoverPaths(home, address, platform) {
  const { hostname, pathname } = new URL(address);
  const [, userId, name, ...rest] = pathname.split('/');
  if (hostname !== 'steam' || !/^\d+$/.test(userId) || !COVER_FILE.test(name) || rest.length > 0) {
    return [];
  }
  return getSteamDirectories(home, platform).map((directory) =>
    path.join(directory, 'userdata', userId, 'config/grid', name),
  );
}

module.exports = { COVER_SCHEME, getCoverPaths, getShortcutUrl, refreshSteamShortcuts };
