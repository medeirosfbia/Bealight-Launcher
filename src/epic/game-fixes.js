const { spawn } = require('node:child_process');
const { access, mkdir, readFile, rename, stat, writeFile } = require('node:fs/promises');
const path = require('node:path');

// Lista pública mantida pelo projeto Heroic. Ela é baixada inteira para não informar
// ao servidor qual jogo está sendo aberto.
const KNOWN_FIXES_URL =
  'https://raw.githubusercontent.com/Heroic-Games-Launcher/known-fixes/main/known_fixes.json';
const CACHE_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10000;
const COMPONENT_NAME = /^[a-z0-9][a-z0-9_]*$/i;

async function readCachedFixes(cachePath) {
  try {
    return JSON.parse(await readFile(cachePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

async function getKnownFixes(userDataPath, fetchImpl = fetch) {
  const cachePath = path.join(userDataPath, 'epic', 'known-fixes.json');
  const cached = await readCachedFixes(cachePath);
  if (cached && Date.now() - (await stat(cachePath)).mtimeMs < CACHE_MS) {
    return cached;
  }
  try {
    const response = await fetchImpl(KNOWN_FIXES_URL, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`A lista de correções retornou HTTP ${response.status}.`);
    }
    const fixes = await response.json();
    if (!fixes?.epic || typeof fixes.epic !== 'object') {
      throw new Error('A lista de correções tem um formato inesperado.');
    }
    await mkdir(path.dirname(cachePath), { recursive: true, mode: 0o700 });
    await writeFile(`${cachePath}.part`, JSON.stringify(fixes), { mode: 0o600 });
    await rename(`${cachePath}.part`, cachePath);
    return fixes;
  } catch (error) {
    console.error('Não foi possível atualizar a lista de correções dos jogos.', error);
    return cached ?? { epic: {} };
  }
}

// Só os nomes de componentes do winetricks são usados. Nomes fora do padrão são
// ignorados para a lista não conseguir passar opções ou caminhos ao comando.
async function getGameComponents(userDataPath, appName, fetchImpl) {
  const { epic } = await getKnownFixes(userDataPath, fetchImpl);
  const components = Object.hasOwn(epic, appName) ? epic[appName]?.winetricks : null;
  return (Array.isArray(components) ? components : []).filter(
    (name) => typeof name === 'string' && COMPONENT_NAME.test(name),
  );
}

async function findMissingComponents(winePrefix, components) {
  const installed = new Set();
  for (const file of ['winetricks.log', 'pfx/winetricks.log']) {
    try {
      const log = await readFile(path.join(winePrefix, file), 'utf8');
      log.split(/\r?\n/).forEach((line) => installed.add(line.trim()));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
  }
  return components.filter((name) => !installed.has(name));
}

// Só as versões GE e UMU do Proton trazem o winetricks.
async function hasWinetricks(protonPath) {
  if (!protonPath) {
    return true;
  }
  try {
    await access(path.join(protonPath, 'protonfixes'));
    return true;
  } catch {
    return false;
  }
}

// Instala no prefixo o que falta para o jogo. Uma falha aqui não impede a abertura:
// o aviso fica em run.warning e aparece se o jogo não funcionar.
async function installComponents(monitor, run, env, components) {
  if (components.length === 0) {
    return;
  }
  const missing = await findMissingComponents(env.WINEPREFIX, components);
  if (missing.length === 0) {
    return;
  }
  const names = missing.join(', ');
  if (!(await hasWinetricks(env.PROTONPATH))) {
    monitor.warn(
      run,
      `Este jogo precisa de ${names}, e a versão escolhida do Proton não consegue instalar. Escolha uma versão GE-Proton em “Opções do Wine”.`,
    );
    return;
  }

  monitor.setStep(run, `Instalando componentes do jogo: ${names}…`);
  const logDescriptor = await monitor.openLog(run);
  const child = spawn('umu-run', ['winetricks', ...missing], {
    env: monitor.getEnvironment(run, { ...process.env, ...env }),
    stdio: ['ignore', logDescriptor, logDescriptor],
    detached: true,
  });
  run.child = child;
  try {
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', resolve);
      if (run.stopping) {
        void monitor.terminate(run);
      }
    });
  } finally {
    run.child = null;
  }
  // O log dos componentes não descreve o jogo e não deve ser lido como se fosse dele.
  run.offset = (await run.log.stat()).size;
  monitor.setStep(run, null);
  if (!run.stopping && (await findMissingComponents(env.WINEPREFIX, missing)).length > 0) {
    monitor.warn(
      run,
      `Não foi possível instalar ${names}, de que este jogo precisa. Verifique a conexão e tente novamente.`,
    );
  }
}

module.exports = { findMissingComponents, getGameComponents, installComponents };
