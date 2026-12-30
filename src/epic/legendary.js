const { createHash, randomUUID } = require('node:crypto');
const { chmod, mkdir, readFile, readdir, rename, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');

const execFileAsync = promisify(execFile);
const RELEASES_API = 'https://api.github.com/repos/legendary-gl/legendary/releases/latest';
const MAX_DOWNLOAD_SIZE = 32 * 1024 * 1024;

function getAssetName(platform, architecture) {
  const platformNames = {
    linux: 'linux',
    win32: 'windows',
    darwin: 'macOS',
  };
  const releasePlatform = platformNames[platform];
  if (!releasePlatform || !['x64', 'arm64'].includes(architecture)) {
    throw new Error(`Legendary não tem binário suportado para ${platform}/${architecture}.`);
  }

  const extension = platform === 'win32' ? '.exe' : '';
  return `legendary_${releasePlatform}_${architecture}${extension}`;
}

async function fetchLatestRelease(fetchImpl, platform, architecture) {
  const response = await fetchImpl(RELEASES_API, {
    headers: {
      accept: 'application/vnd.github+json',
      'user-agent': 'BibliotecaUnificada/1.0',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error(`GitHub retornou HTTP ${response.status} ao consultar Legendary.`);
  }

  const release = await response.json();
  if (
    release.draft ||
    release.prerelease ||
    typeof release.tag_name !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(release.tag_name)
  ) {
    throw new Error('A resposta do GitHub não contém uma versão estável válida do Legendary.');
  }

  const assetName = getAssetName(platform, architecture);
  const asset = release.assets?.find((candidate) => candidate.name === assetName);
  if (!asset || typeof asset.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) {
    throw new Error(`O release do Legendary não fornece ${assetName} com digest SHA-256.`);
  }

  const downloadUrl = new URL(asset.browser_download_url);
  if (
    downloadUrl.protocol !== 'https:' ||
    downloadUrl.hostname !== 'github.com' ||
    !downloadUrl.pathname.startsWith('/legendary-gl/legendary/releases/download/')
  ) {
    throw new Error('O release do Legendary contém uma URL de download não confiável.');
  }

  return {
    version: release.tag_name,
    assetName,
    digest: asset.digest.slice('sha256:'.length),
    size: asset.size,
    downloadUrl: downloadUrl.href,
  };
}

async function verifyManagedBinary(binaryPath, metadataPath) {
  let binary;
  let metadataText;
  try {
    [binary, metadataText] = await Promise.all([
      readFile(binaryPath),
      readFile(metadataPath, 'utf8'),
    ]);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }

  let metadata;
  try {
    metadata = JSON.parse(metadataText);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }

  const digest = createHash('sha256').update(binary).digest('hex');
  return digest === metadata.digest ? metadata : null;
}

async function findManagedBinary(releasesDirectory) {
  let versions;
  try {
    versions = await readdir(releasesDirectory);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }

  const candidates = versions
    .filter((version) => /^\d+\.\d+\.\d+$/.test(version))
    .sort((left, right) => compareVersions(right, left));

  for (const version of candidates) {
    const folder = path.join(releasesDirectory, version);
    let metadata;
    try {
      metadata = JSON.parse(await readFile(path.join(folder, 'verified.json'), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) {
        continue;
      }
      throw error;
    }
    const binaryPath = path.join(folder, metadata.assetName);
    if (await verifyManagedBinary(binaryPath, path.join(folder, 'verified.json'))) {
      return { path: binaryPath, version, metadata };
    }
  }
  return null;
}

function compareVersions(left, right) {
  const leftParts = left.split('.').map(Number);
  const rightParts = right.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] - rightParts[index];
    }
  }
  return 0;
}

async function readBoundedResponse(response, maxSize) {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxSize) {
    throw new Error('O binário do Legendary excede o tamanho máximo permitido.');
  }
  if (!response.body) {
    throw new Error('O download do Legendary não retornou conteúdo.');
  }

  const chunks = [];
  let totalSize = 0;
  for await (const chunk of response.body) {
    totalSize += chunk.length;
    if (totalSize > maxSize) {
      throw new Error('O binário do Legendary excede o tamanho máximo permitido.');
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks, totalSize);
}

async function runVersionCheck(binaryPath) {
  const { stdout } = await execFileAsync(binaryPath, ['--version'], {
    timeout: 10000,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });
  return stdout.trim();
}

async function ensureLegendary(
  userDataPath,
  {
    fetchImpl = globalThis.fetch,
    platform = process.platform,
    architecture = process.arch,
  } = {},
) {
  const releasesDirectory = path.join(userDataPath, 'epic', 'legendary', 'releases');
  let release;
  let updateWarning = null;
  try {
    release = await fetchLatestRelease(fetchImpl, platform, architecture);
  } catch (error) {
    const installed = await findManagedBinary(releasesDirectory);
    if (!installed) {
      throw error;
    }
    updateWarning = `Não foi possível verificar atualizações; usando Legendary ${installed.version}.`;
    const versionOutput = await runVersionCheck(installed.path);
    return { path: installed.path, version: installed.version, versionOutput, updateWarning };
  }

  const targetDirectory = path.join(releasesDirectory, release.version);
  const binaryPath = path.join(targetDirectory, release.assetName);
  const metadataPath = path.join(targetDirectory, 'verified.json');
  const installedMetadata = await verifyManagedBinary(binaryPath, metadataPath);

  if (installedMetadata?.digest === release.digest) {
    const versionOutput = await runVersionCheck(binaryPath);
    return { path: binaryPath, version: release.version, versionOutput, updateWarning };
  }

  if (!Number.isSafeInteger(release.size) || release.size <= 0 || release.size > MAX_DOWNLOAD_SIZE) {
    throw new Error('O tamanho informado para o binário do Legendary é inválido.');
  }

  await mkdir(targetDirectory, { recursive: true, mode: 0o700 });
  const temporaryPath = path.join(targetDirectory, `.download-${randomUUID()}`);
  try {
    const response = await fetchImpl(release.downloadUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) {
      throw new Error(`Download do Legendary falhou com HTTP ${response.status}.`);
    }
    const finalUrl = new URL(response.url);
    if (
      finalUrl.protocol !== 'https:' ||
      (finalUrl.hostname !== 'github.com' &&
        !finalUrl.hostname.endsWith('.githubusercontent.com'))
    ) {
      throw new Error('O download do Legendary foi redirecionado para um host não confiável.');
    }

    const binary = await readBoundedResponse(response, MAX_DOWNLOAD_SIZE);
    if (binary.length !== release.size || binary.length > MAX_DOWNLOAD_SIZE) {
      throw new Error('O tamanho do binário baixado do Legendary não corresponde ao release.');
    }
    const digest = createHash('sha256').update(binary).digest('hex');
    if (digest !== release.digest) {
      throw new Error('A verificação SHA-256 do binário do Legendary falhou.');
    }

    await writeFile(temporaryPath, binary, { mode: 0o700, flag: 'wx' });
    if (platform !== 'win32') {
      await chmod(temporaryPath, 0o700);
    }
    await rename(temporaryPath, binaryPath);
    await writeFile(
      metadataPath,
      JSON.stringify(
        {
          version: release.version,
          assetName: release.assetName,
          digest: release.digest,
          verifiedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );

    const versionOutput = await runVersionCheck(binaryPath);
    return { path: binaryPath, version: release.version, versionOutput, updateWarning };
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

module.exports = {
  ensureLegendary,
  getAssetName,
};
