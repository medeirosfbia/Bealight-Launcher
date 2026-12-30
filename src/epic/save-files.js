const { createHash } = require('node:crypto');
const { cp, mkdir, readFile, readdir, rm, stat } = require('node:fs/promises');
const path = require('node:path');

const MAX_SAVE_SIZE = 512 * 1024 * 1024;

function toPattern(glob, platform) {
  const source = glob.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${source}$`, platform === 'win32' ? 'is' : 's');
}

// Cada jogo pode dizer quais arquivos da pasta vão para a nuvem. A regra precisa ser a mesma
// do Legendary: uma pasta terminada em barra, o fim do nome ou um padrão com "*".
function createFilter({ include, exclude }, platform = process.platform) {
  const matches = (name, patterns) =>
    patterns.some(
      (pattern) =>
        (pattern.endsWith('/') && name.startsWith(pattern)) ||
        name.endsWith(pattern) ||
        toPattern(pattern, platform).test(name),
    );
  return (name) => {
    if (include) {
      return matches(name, include);
    }
    return !(exclude && matches(name, exclude));
  };
}

async function listFiles(directory, prefix = '') {
  let entries;
  try {
    entries = await readdir(path.join(directory, prefix), { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const found = await Promise.all(
    entries.map(async (entry) => {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        return listFiles(directory, name);
      }
      const file = await stat(path.join(directory, name)).catch(() => null);
      return file?.isFile() ? [{ name, size: file.size, modifiedAt: file.mtimeMs }] : [];
    }),
  );
  return found.flat();
}

// Retrato dos saves de uma pasta. A comparação é pelo conteúdo, porque copiar um arquivo ou
// abrir o jogo muda as datas sem mudar o progresso. Sem arquivos, devolve null.
async function readSnapshot(directory, filter) {
  const files = (await listFiles(directory)).filter((file) => filter(file.name));
  if (files.length === 0) {
    return null;
  }
  if (files.reduce((total, file) => total + file.size, 0) > MAX_SAVE_SIZE) {
    throw new Error('A pasta de saves é grande demais para sincronizar com segurança.');
  }
  files.sort((first, second) => (first.name < second.name ? -1 : 1));
  const hash = createHash('sha256');
  for (const { name } of files) {
    const content = createHash('sha256').update(await readFile(path.join(directory, name)));
    hash.update(`${name}\0${content.digest('hex')}\n`);
  }
  return {
    fingerprint: hash.digest('hex'),
    names: files.map((file) => file.name),
    modifiedAt: new Date(Math.max(...files.map((file) => file.modifiedAt))).toISOString(),
  };
}

async function copyFiles(source, target, names) {
  for (const name of names) {
    await mkdir(path.dirname(path.join(target, name)), { recursive: true });
    await cp(path.join(source, name), path.join(target, name), {
      force: true,
      dereference: true,
      preserveTimestamps: true,
    });
  }
}

// Troca os saves da pasta pelos baixados. Se algo falhar no meio, volta os que estavam lá.
async function replaceFiles(directory, current, staged, incoming, backup) {
  try {
    await mkdir(directory, { recursive: true });
    for (const name of current) {
      await rm(path.join(directory, name), { force: true });
    }
    await copyFiles(staged, directory, incoming);
  } catch (error) {
    if (backup) {
      for (const name of incoming) {
        await rm(path.join(directory, name), { force: true });
      }
      await copyFiles(backup, directory, current);
    }
    throw error;
  }
}

module.exports = { copyFiles, createFilter, listFiles, readSnapshot, replaceFiles };
