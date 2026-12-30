const { createHash, randomUUID } = require('node:crypto');
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');

// Alguns jogos só abrem se o processo que os iniciou se chamar EpicGamesLauncher.exe.
// Este programa (licença MIT) só inicia o jogo com esse nome e espera ele fechar.
// A versão é fixa, e o arquivo só é usado se o SHA-256 conferir.
const DOWNLOAD_URL =
  'https://github.com/BananaWorks07/heroic-epic-integration/releases/download/v0.4/EpicGamesLauncher.exe';
const DIGEST = '1feb21e21e19cbb34e881791c8f2557769f59231e46850915d49a6d0c1ce4583';
const REQUEST_TIMEOUT_MS = 30000;

function isExpected(binary, digest) {
  return createHash('sha256').update(binary).digest('hex') === digest;
}

async function ensureFakeLauncher(userDataPath, { fetchImpl = fetch, digest = DIGEST } = {}) {
  const directory = path.join(userDataPath, 'epic', 'fake-launcher');
  const target = path.join(directory, 'EpicGamesLauncher.exe');
  try {
    if (isExpected(await readFile(target), digest)) {
      return target;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
  const response = await fetchImpl(DOWNLOAD_URL, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`O download do EpicGamesLauncher.exe retornou HTTP ${response.status}.`);
  }
  const binary = Buffer.from(await response.arrayBuffer());
  if (!isExpected(binary, digest)) {
    throw new Error('A verificação SHA-256 do EpicGamesLauncher.exe falhou.');
  }
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(directory, `.download-${randomUUID()}`);
  try {
    await writeFile(temporary, binary, { mode: 0o600, flag: 'wx' });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  return target;
}

// O programa junta os argumentos com espaços, sem aspas. Os que têm espaço precisam
// chegar a ele já entre aspas, no formato da linha de comando do Windows.
function quoteArgument(value) {
  if (value !== '' && !/[\s"]/.test(value)) {
    return value;
  }
  return `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

module.exports = { ensureFakeLauncher, quoteArgument };
