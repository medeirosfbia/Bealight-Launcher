const { readFile, readdir } = require('node:fs/promises');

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

module.exports = {
  findProcessesByEnv,
};
