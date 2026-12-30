const { statfsSync } = require('node:fs');
const {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');

const execFileAsync = promisify(execFile);
const TMPFS_MAGIC = 0x01021994;
const AUTH_HELPER_URL = 'https://legendary.gl/epiclogin';

function extractAuthorizationCode(input) {
  if (typeof input !== 'string') {
    throw new TypeError('Informe o código de autorização retornado pela Epic.');
  }

  let code = input.trim();
  if (code.startsWith('{')) {
    let response;
    try {
      response = JSON.parse(code);
    } catch {
      throw new TypeError('O conteúdo colado não é um JSON válido da Epic.');
    }
    code = response.authorizationCode;
  }

  if (typeof code !== 'string' || !code.trim() || code.length > 4096 || /[\r\n]/.test(code)) {
    throw new TypeError('O código de autorização da Epic é inválido.');
  }
  return code.trim();
}

function validateUserData(data) {
  if (
    typeof data !== 'object' ||
    data === null ||
    typeof data.refresh_token !== 'string' ||
    !data.refresh_token
  ) {
    throw new Error('O Legendary não retornou uma sessão Epic válida.');
  }
  return data;
}

class LegendarySession {
  constructor({ userDataPath, safeStorage, getBinaryPath, platform = process.platform }) {
    this.userDataPath = userDataPath;
    this.safeStorage = safeStorage;
    this.getBinaryPath = getBinaryPath;
    this.platform = platform;
    this.storageDirectory = path.join(userDataPath, 'epic', 'legendary');
    this.credentialsPath = path.join(this.storageDirectory, 'credentials.bin');
    this.cacheDirectory = path.join(this.storageDirectory, 'cache');
    this.runtimeDirectory = null;
    this.login = null;
    this.loginCompletion = null;
    this.commandOperation = null;
    this.busy = false;
  }

  async assertSecureStorage() {
    if (!(await this.safeStorage.isAsyncEncryptionAvailable())) {
      throw new Error('O armazenamento seguro do sistema não está disponível.');
    }
    if (this.platform === 'linux') {
      const backend = this.safeStorage.getSelectedStorageBackend();
      if (backend === 'basic_text' || backend === 'unknown') {
        throw new Error(
          'Configure GNOME Keyring ou KWallet antes de conectar a conta Epic.',
        );
      }
    }
  }

  async getRuntimeDirectory() {
    if (this.platform !== 'linux' || typeof process.getuid !== 'function') {
      throw new Error('A autenticação Epic está habilitada inicialmente apenas no Linux.');
    }

    const uid = process.getuid();
    const candidates = [process.env.XDG_RUNTIME_DIR, '/dev/shm'].filter(Boolean);
    let baseDirectory;
    for (const candidate of candidates) {
      try {
        const filesystem = statfsSync(candidate);
        const details = await stat(candidate);
        if (
          filesystem.type === TMPFS_MAGIC &&
          details.isDirectory() &&
          (candidate === '/dev/shm' ||
            (details.uid === uid && (details.mode & 0o077) === 0))
        ) {
          baseDirectory = candidate;
          break;
        }
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
          throw error;
        }
      }
    }

    if (!baseDirectory) {
      throw new Error('Não foi encontrado armazenamento temporário em RAM para a sessão Epic.');
    }

    const applicationDirectory = path.join(baseDirectory, `biblioteca-epic-${uid}`);
    await mkdir(applicationDirectory, { recursive: true, mode: 0o700 });
    await chmod(applicationDirectory, 0o700);
    const directoryInfo = await stat(applicationDirectory);
    if (
      directoryInfo.uid !== uid ||
      (directoryInfo.mode & 0o077) !== 0 ||
      statfsSync(applicationDirectory).type !== TMPFS_MAGIC
    ) {
      throw new Error('O diretório temporário da sessão Epic não está protegido.');
    }

    this.runtimeDirectory = applicationDirectory;
    return applicationDirectory;
  }

  async prepareProfile({ restoreCredentials }) {
    await this.assertSecureStorage();
    const runtimeDirectory = await this.getRuntimeDirectory();
    const entries = await readdir(runtimeDirectory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith('session-')) {
        await rm(path.join(runtimeDirectory, entry.name), { recursive: true, force: true });
      }
    }

    const profilePath = await mkdtemp(path.join(runtimeDirectory, 'session-'));
    try {
      await chmod(profilePath, 0o700);
      await mkdir(this.cacheDirectory, { recursive: true, mode: 0o700 });
      const legacyCredentialsPath = path.join(this.cacheDirectory, 'user.json');
      try {
        const legacyCredentials = validateUserData(
          JSON.parse(await readFile(legacyCredentialsPath, 'utf8')),
        );
        await this.storeCredentials(legacyCredentials);
        await rm(legacyCredentialsPath, { force: true });
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }

      const cacheEntries = await readdir(this.cacheDirectory);
      for (const name of cacheEntries) {
        if (name === 'user.json' || name === 'user.json.lock' || name === 'credentials.bin') {
          continue;
        }
        await cp(
          path.join(this.cacheDirectory, name),
          path.join(profilePath, name),
          { recursive: true, force: true },
        );
      }

      if (restoreCredentials) {
        await this.restoreCredentials(profilePath);
      }
      return profilePath;
    } catch (error) {
      await rm(profilePath, { recursive: true, force: true });
      throw error;
    }
  }

  async restoreCredentials(profilePath) {
    let encrypted;
    try {
      encrypted = await readFile(this.credentialsPath);
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new Error('Conecte sua conta Epic antes de sincronizar a biblioteca.');
      }
      throw error;
    }

    const decrypted = await this.safeStorage.decryptStringAsync(encrypted);
    const userData = validateUserData(JSON.parse(decrypted.result));
    await writeFile(
      path.join(profilePath, 'user.json'),
      JSON.stringify(userData, null, 2),
      { mode: 0o600, flag: 'wx' },
    );
    if (decrypted.shouldReEncrypt) {
      await this.storeCredentials(userData);
    }
  }

  async storeCredentialsFromProfile(profilePath) {
    let serialized;
    try {
      serialized = await readFile(path.join(profilePath, 'user.json'), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') {
        return false;
      }
      throw error;
    }
    const userData = validateUserData(JSON.parse(serialized));
    await this.storeCredentials(userData);
    return true;
  }

  async storeCredentials(userData) {
    await this.assertSecureStorage();
    const encrypted = await this.safeStorage.encryptStringAsync(
      JSON.stringify(validateUserData(userData)),
    );
    await mkdir(this.storageDirectory, { recursive: true, mode: 0o700 });
    const temporaryPath = path.join(this.storageDirectory, `.credentials-${randomUUID()}`);
    try {
      await writeFile(temporaryPath, encrypted, { mode: 0o600, flag: 'wx' });
      await rename(temporaryPath, this.credentialsPath);
    } finally {
      await rm(temporaryPath, { force: true });
    }
  }

  async persistNonSecretCache(profilePath) {
    await mkdir(this.cacheDirectory, { recursive: true, mode: 0o700 });
    const entries = await readdir(profilePath);
    for (const name of entries) {
      if (name === 'user.json' || name === 'user.json.lock') {
        continue;
      }
      await cp(path.join(profilePath, name), path.join(this.cacheDirectory, name), {
        recursive: true,
        force: true,
      });
    }
  }

  async cleanupProfile(profilePath) {
    if (profilePath) {
      await rm(profilePath, { recursive: true, force: true });
    }
  }

  async beginLogin(openExternal) {
    if (this.busy) {
      throw new Error('Outra operação Epic já está em andamento.');
    }
    this.busy = true;
    let profilePath;
    try {
      await this.assertSecureStorage();
      const binaryPath = await this.getBinaryPath();
      profilePath = await this.prepareProfile({ restoreCredentials: false });
      try {
        await readFile(this.credentialsPath);
        throw new Error('Já existe uma conta Epic conectada.');
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error;
        }
      }

      const child = spawn(binaryPath, ['auth', '--disable-webview'], {
        env: {
          ...process.env,
          BROWSER: 'true',
          LEGENDARY_CONFIG_PATH: profilePath,
        },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      child.stderr.resume();

      const exitPromise = new Promise((resolve) => {
        child.once('error', (error) => resolve({ error }));
        child.once('exit', (code, signal) => resolve({ code, signal }));
      });

      this.login = { child, profilePath, exitPromise };
      await this.waitForAuthorizationPrompt(child, exitPromise);
      await openExternal(AUTH_HELPER_URL);
      return { loginUrl: AUTH_HELPER_URL };
    } catch (error) {
      if (this.login) {
        await this.cancelLogin();
      } else {
        if (profilePath) {
          await this.cleanupProfile(profilePath);
        }
        this.busy = false;
      }
      throw error;
    }
  }

  async waitForAuthorizationPrompt(child, exitPromise) {
    await new Promise((resolve, reject) => {
      let output = '';
      let settled = false;
      const finish = (error) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeout);
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      };
      const timeout = setTimeout(
        () => finish(new Error('O Legendary não iniciou o fluxo de autenticação a tempo.')),
        120000,
      );

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        output = `${output}${chunk}`.slice(-8192);
        if (output.includes('authorizationCode')) {
          finish();
        }
      });
      void exitPromise.then((result) => {
        if (result.error) {
          finish(new Error('Não foi possível iniciar o Legendary.'));
        } else {
          finish(new Error('O Legendary encerrou antes de solicitar o código da Epic.'));
        }
      });
    });
  }

  async completeLogin(input) {
    if (!this.login) {
      throw new Error('Inicie a conexão Epic antes de enviar o código.');
    }
    const authorizationCode = extractAuthorizationCode(input);
    const login = this.login;
    const completion = this.finishLogin(login, authorizationCode);
    this.loginCompletion = completion;
    try {
      return await completion;
    } finally {
      if (this.loginCompletion === completion) {
        this.loginCompletion = null;
      }
    }
  }

  async finishLogin(login, authorizationCode) {
    try {
      login.child.stdin.end(`${authorizationCode}\n`);
      let timeout;
      const result = await Promise.race([
        login.exitPromise,
        new Promise((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('A autenticação Epic excedeu o tempo limite.')),
            120000,
          );
        }),
      ]).finally(() => clearTimeout(timeout));
      if (result.error || result.code !== 0) {
        throw new Error('A autenticação Epic falhou. Verifique o código e tente novamente.');
      }

      if (!(await this.storeCredentialsFromProfile(login.profilePath))) {
        throw new Error('O Legendary terminou sem salvar uma sessão Epic.');
      }
      await this.persistNonSecretCache(login.profilePath);
      return { connected: true };
    } catch (error) {
      if (login.child.exitCode === null) {
        login.child.kill();
        await login.exitPromise;
      }
      throw error;
    } finally {
      this.login = null;
      this.busy = false;
      await this.cleanupProfile(login.profilePath);
    }
  }

  async cancelLogin() {
    const login = this.login;
    if (!login) {
      return;
    }
    if (this.loginCompletion) {
      login.child.kill();
      await this.loginCompletion.catch(() => {});
      return;
    }
    this.login = null;
    login.child.kill();
    await login.exitPromise;
    await this.cleanupProfile(login.profilePath);
    this.busy = false;
  }

  async run(args) {
    const output = await this.runCommands([args]);
    return output[0];
  }

  async runCommands(commands) {
    if (this.busy) {
      throw new Error('Outra operação Epic já está em andamento.');
    }
    this.busy = true;
    const operation = this.executeCommands(commands);
    this.commandOperation = operation;
    try {
      return await operation;
    } finally {
      if (this.commandOperation === operation) {
        this.commandOperation = null;
      }
      this.busy = false;
    }
  }

  async executeCommands(commands) {
    let profilePath;
    let commandError;
    try {
      profilePath = await this.prepareProfile({ restoreCredentials: true });
      const binaryPath = await this.getBinaryPath();
      const outputs = [];
      for (const args of commands) {
        try {
          outputs.push(
            await execFileAsync(binaryPath, args, {
              cwd: profilePath,
              env: { ...process.env, LEGENDARY_CONFIG_PATH: profilePath },
              timeout: 180000,
              maxBuffer: 32 * 1024 * 1024,
              windowsHide: true,
            }),
          );
        } catch (error) {
          commandError = { command: args[0], error };
          break;
        }
      }
      await this.storeCredentialsFromProfile(profilePath);
      await this.persistNonSecretCache(profilePath);
      if (commandError) {
        throw new Error(
          `O Legendary falhou ao executar ${commandError.command} (código ${commandError.error.code ?? 'desconhecido'}).`,
        );
      }
      return outputs.map((result) => result.stdout);
    } finally {
      await this.cleanupProfile(profilePath);
    }
  }

  async getStatus() {
    await this.assertSecureStorage();
    try {
      await readFile(this.credentialsPath);
      return { connected: true };
    } catch (error) {
      if (error.code === 'ENOENT') {
        return { connected: false };
      }
      throw error;
    }
  }

  async close() {
    await this.cancelLogin();
    if (this.commandOperation) {
      await this.commandOperation;
    }
  }
}

module.exports = {
  AUTH_HELPER_URL,
  LegendarySession,
  extractAuthorizationCode,
};
