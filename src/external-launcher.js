const { spawn } = require('node:child_process');
const { constants } = require('node:fs');
const { access } = require('node:fs/promises');
const path = require('node:path');

// Procura os comandos na ordem dada, em todas as pastas do PATH.
async function findCommand(names, searchPath = '') {
  const directories = searchPath.split(path.delimiter).filter(path.isAbsolute);
  for (const name of names) {
    for (const directory of directories) {
      const file = path.join(directory, name);
      try {
        await access(file, constants.X_OK);
        return file;
      } catch {
        // Continua procurando nas outras pastas.
      }
    }
  }
  return null;
}

// Abre outro programa, que continua aberto se este app for fechado.
async function startDetached(command, args, env) {
  const { ELECTRON_RENDERER_URL: _ownPage, ...childEnv } = env;
  const child = spawn(command, args, { env: childEnv, stdio: 'ignore', detached: true });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.unref();
}

module.exports = { findCommand, startDetached };
