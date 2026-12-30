const { execFile } = require('node:child_process');
const { readFile, readdir } = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const LIST_PROCESSES = [
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  "Get-CimInstance Win32_Process -Filter 'ExecutablePath IS NOT NULL' | " +
    "ForEach-Object { '{0} {1}' -f $_.ProcessId, $_.ExecutablePath }",
].join('; ');

// Procura processos do usuário por uma variável de ambiente. Alcança também os que
// rodam no contêiner do Proton, que não pertencem ao grupo do processo original.
async function findProcessesByEnv(name, matches) {
  let entries;
  try {
    entries = (await readdir('/proc')).filter((entry) => /^\d+$/.test(entry));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const prefix = `${name}=`;
  const found = await Promise.all(
    entries.map(async (pid) => {
      try {
        const variable = (await readFile(`/proc/${pid}/environ`, 'utf8'))
          .split('\0')
          .find((entry) => entry.startsWith(prefix));
        return variable && matches(variable.slice(prefix.length)) ? Number(pid) : null;
      } catch {
        // Processos de outros usuários ou que acabaram de terminar.
        return null;
      }
    }),
  );
  return found.filter((pid) => pid !== null);
}

function getSystemTool(...parts) {
  return path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', ...parts);
}

// Linhas "número caminho". No Windows, maiúsculas e minúsculas não diferenciam pastas.
function filterProcessesIn(output, directory) {
  const parent = path.win32.resolve(directory);
  return output.split(/\r?\n/).flatMap((line) => {
    const [, pid, file] = /^(\d+) (.+)$/.exec(line.trim()) ?? [];
    if (!file) {
      return [];
    }
    const relative = path.win32.relative(parent, file);
    const inside = relative && !relative.startsWith('..') && !path.win32.isAbsolute(relative);
    return inside ? [Number(pid)] : [];
  });
}

// O Windows não mostra as variáveis de outro processo. Um jogo é reconhecido pelos
// programas abertos de dentro da pasta dele, o que inclui os que o iniciador abriu.
async function findProcessesIn(directory) {
  const { stdout } = await execFileAsync(
    getSystemTool('WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', LIST_PROCESSES],
    { timeout: 20000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
  );
  return filterProcessesIn(stdout, directory);
}

// Encerra processos do Windows com os filhos deles. Sem "force", só pede para fechar.
async function killWindowsProcesses(pids, { force }) {
  if (pids.length === 0) {
    return;
  }
  try {
    await execFileAsync(
      getSystemTool('taskkill.exe'),
      [...pids.flatMap((pid) => ['/PID', String(pid)]), '/T', ...(force ? ['/F'] : [])],
      { timeout: 20000, windowsHide: true },
    );
  } catch (error) {
    // O taskkill falha também quando o processo já terminou ou não aceita o pedido.
    if (typeof error.code !== 'number') {
      throw error;
    }
  }
}

module.exports = {
  filterProcessesIn,
  findProcessesByEnv,
  findProcessesIn,
  killWindowsProcesses,
};
