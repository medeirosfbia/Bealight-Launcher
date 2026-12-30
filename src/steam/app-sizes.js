const { readdir, readFile, realpath } = require('node:fs/promises');
const path = require('node:path');
const { getSteamDirectories } = require('./local');

// Informações dos jogos que o cliente da Steam guarda em vários arquivos binários:
// cabeçalho, índice com um item por jogo, tabela com os nomes dos campos e os dados.
const MAGIC = 0x0756442a;
const VERSION = 1;
const HEADER_SIZE = 44;
const ENTRY_SIZE = 80;
const CHECKSUM_SIZE = 20;

function readFields(buffer, start, names) {
  let offset = start;
  const readText = () => {
    const end = buffer.indexOf(0, offset);
    if (end < 0) {
      throw new RangeError('Texto sem fim.');
    }
    const text = buffer.toString('utf8', offset, end);
    offset = end + 1;
    return text;
  };
  const readObject = () => {
    const object = Object.create(null);
    for (;;) {
      const type = buffer.readUInt8(offset);
      offset += 1;
      if (type === 8) {
        return object;
      }
      const name = names[buffer.readUInt32LE(offset)];
      offset += 4;
      if (type === 0) {
        object[name] = readObject();
      } else if (type === 1) {
        object[name] = readText();
      } else if (type === 2 || type === 3 || type === 6) {
        object[name] = type === 3 ? buffer.readFloatLE(offset) : buffer.readInt32LE(offset);
        offset += 4;
      } else if (type === 7 || type === 10) {
        object[name] = String(buffer.readBigUInt64LE(offset));
        offset += 8;
      } else {
        throw new RangeError(`Campo de tipo ${type} desconhecido.`);
      }
    }
  };
  return readObject();
}

function parseAppInfo(buffer, wanted) {
  const apps = new Map();
  if (buffer.readUInt32LE(0) !== MAGIC || buffer.readUInt32LE(4) !== VERSION) {
    throw new Error('Formato de informações da Steam desconhecido.');
  }
  const namesStart = HEADER_SIZE + buffer.readUInt32LE(20);
  const dataStart = namesStart + buffer.readUInt32LE(28);
  let names = null;
  for (let index = 0; index < buffer.readUInt32LE(16); index += 1) {
    const entry = HEADER_SIZE + index * ENTRY_SIZE;
    const appId = String(buffer.readUInt32LE(entry));
    if (wanted.has(appId)) {
      names ??= buffer.toString('utf8', namesStart, dataStart).split('\0');
      const start = dataStart + buffer.readUInt32LE(entry + 4) + CHECKSUM_SIZE;
      apps.set(appId, readFields(buffer, start, names).appinfo);
    }
  }
  return apps;
}

// Soma as partes do jogo que a Steam baixaria: a versão de Windows (a que roda pelo Proton)
// se houver, um só idioma e nada de DLC ou de componentes compartilhados.
function getAppSize(app) {
  let depots = Object.values(app?.depots ?? {}).filter(
    (depot) =>
      depot?.manifests?.public && !depot.dlcappid && !depot.sharedinstall &&
      depot.config?.lowviolence !== '1',
  );
  const isFor = (depot, field, value) => {
    const accepted = depot.config?.[field];
    return !accepted || String(accepted).split(',').includes(value);
  };
  const keep = (field, value) => {
    const matches = depots.filter((depot) => isFor(depot, field, value));
    depots = matches.length > 0 ? matches : depots;
  };
  keep('oslist', 'windows');
  keep('osarch', '64');
  const hasPortuguese = depots.some((depot) => depot.config?.language === 'brazilian');
  keep('language', hasPortuguese ? 'brazilian' : 'english');

  const sum = (field) =>
    depots.reduce((total, depot) => total + (Number(depot.manifests.public[field]) || 0), 0);
  const disk = sum('size');
  return disk > 0 ? { download: sum('download'), disk } : null;
}

// Tamanho dos jogos da Steam segundo o próprio cliente, sem consultar a internet.
async function readAppSizes(home, appIds, platform) {
  const wanted = new Set(appIds);
  const sizes = new Map();
  const directories = new Set();
  for (const directory of getSteamDirectories(home, platform)) {
    try {
      directories.add(await realpath(path.join(directory, 'appcache/appinfo')));
    } catch {
      // A Steam não está instalada ali, ou é de uma versão sem esses arquivos.
    }
  }
  for (const directory of directories) {
    const files = (await readdir(directory)).filter((name) => /^appinfo_\w+\.vdf$/.test(name));
    await Promise.all(
      files.map(async (name) => {
        try {
          const apps = parseAppInfo(await readFile(path.join(directory, name)), wanted);
          for (const [appId, app] of apps) {
            const size = getAppSize(app);
            if (size) {
              sizes.set(appId, size);
            }
          }
        } catch (error) {
          console.error(`Não foi possível ler os tamanhos em ${name}.`, error);
        }
      }),
    );
  }
  return sizes;
}

module.exports = { getAppSize, readAppSizes };
