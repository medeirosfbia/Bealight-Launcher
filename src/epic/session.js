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
const { describeInstallFailure, parseInstallPercent } = require('./install-output');
const { killWindowsProcesses } = require('./processes');
const { assertSecureStorage } = require('../secure-storage');

const execFileAsync = promisify(execFile);
const TMPFS_MAGIC = 0x01021994;
const CANCEL_TIMEOUT_MS = 30000;
// No Windows, o antivírus pode segurar um arquivo recém-criado por um instante.
const REMOVE_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 };

// O login ocorre na janela do app. Este comando precisa existir e terminar com sucesso:
// se falhar, o Legendary abre o navegador do sistema.
function getSilentBrowser(platform) {
  return platform === 'win32' ? 'cmd.exe /d /c rem %s' : '/bin/true';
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
    this.loginError = null;
    this.commandOperation = null;
    this.gameOperation = null;
    this.activeGameOperation = null;
    this.busy = false;
  }

  async assertSecureStorage() {
    await assertSecureStorage(this.safeStorage, this.platform, 'Epic');
  }

  async getRuntimeDirectory() {
    if (this.platform === 'win32') {
      return this.getWindowsRuntimeDirectory();
    }
    if (this.platform !== 'linux' || typeof process.getuid !== 'function') {
      throw new Error('A autenticação Epic está habilitada apenas no Linux e no Windows.');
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

  // O Windows não oferece uma pasta em RAM. Esta fica nos dados locais do usuário, que
  // outras contas comuns do computador não leem, e é esvaziada a cada operação.
  async getWindowsRuntimeDirectory() {
    const localData = process.env.LOCALAPPDATA;
    if (!localData || !path.isAbsolute(localData)) {
      throw new Error('Não foi encontrada a pasta de dados locais do Windows.');
    }
    const directory = path.join(localData, 'Bealight', 'epic-session');
    await mkdir(directory, { recursive: true });
    this.runtimeDirectory = directory;
    return directory;
  }

  // Ao contrário da RAM, o disco guarda o que sobrou se o app fechou no meio de algo.
  async clearLeftovers() {
    if (this.platform !== 'win32') {
      return;
    }
    const directory = await this.getWindowsRuntimeDirectory();
    for (const name of await readdir(directory)) {
      await rm(path.join(directory, name), REMOVE_OPTIONS);
    }
  }

  async prepareProfile({ restoreCredentials }) {
    await this.assertSecureStorage();
    const runtimeDirectory = await this.getRuntimeDirectory();
    const entries = await readdir(runtimeDirectory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith('session-')) {
        await rm(path.join(runtimeDirectory, entry.name), REMOVE_OPTIONS);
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
    // tmp guarda o progresso de downloads interrompidos; ao terminar, o Legendary
    // apaga o arquivo, e a cópia antiga não pode sobreviver no cache.
    await rm(path.join(this.cacheDirectory, 'tmp'), { recursive: true, force: true });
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
      await rm(profilePath, REMOVE_OPTIONS);
    }
  }

  async beginLogin(openAuthorizationWindow) {
    if (typeof openAuthorizationWindow !== 'function') {
      throw new TypeError('O fluxo de login seguro não está configurado.');
    }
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
          BROWSER: getSilentBrowser(this.platform),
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
      const spawnPromise = new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });

      let resolveAuthorizationPrompt;
      const authorizationPrompt = new Promise((resolve) => {
        resolveAuthorizationPrompt = resolve;
      });
      const login = {
        child,
        profilePath,
        exitPromise,
        authorizationPrompt,
        resolveAuthorizationPrompt,
        abortController: new AbortController(),
        cancelled: false,
      };
      this.login = login;
      let output = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        output = `${output}${chunk}`.slice(-8192);
        if (output.includes('authorizationCode')) {
          login.resolveAuthorizationPrompt();
        }
      });

      await spawnPromise;
      this.loginError = null;
      const completion = this.finishLogin(login, openAuthorizationWindow);
      this.loginCompletion = completion;
      void completion.catch(() => {}).finally(() => {
        if (this.loginCompletion === completion) {
          this.loginCompletion = null;
        }
      });
      return { loginStarted: true };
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

  async finishLogin(login, openAuthorizationWindow) {
    let timeout;
    try {
      const timeoutPromise = new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('O login Epic excedeu o tempo limite.')),
          300000,
        );
      });
      const earlyExit = login.exitPromise.then((result) => {
        if (result.error || result.code !== null) {
          throw new Error('O Legendary encerrou antes de iniciar a autenticação Epic.');
        }
      });
      await Promise.race([login.authorizationPrompt, earlyExit, timeoutPromise]);
      if (login.cancelled) {
        return { connected: false };
      }

      const authorizationCode = await Promise.race([
        openAuthorizationWindow(login.abortController.signal),
        timeoutPromise,
      ]);
      if (login.cancelled) {
        return { connected: false };
      }

      if (
        typeof authorizationCode !== 'string' ||
        !authorizationCode.trim() ||
        authorizationCode.length > 4096 ||
        /[\r\n]/.test(authorizationCode)
      ) {
        throw new Error('A Epic não retornou um código de autorização válido.');
      }
      login.child.stdin.end(`${authorizationCode.trim()}\n`);
      const result = await Promise.race([login.exitPromise, timeoutPromise]);
      if (login.cancelled) {
        return { connected: false };
      }

      if (result.error || result.code !== 0) {
        throw new Error(
          'O login Epic não foi concluído. Feche a janela e tente novamente.',
        );
      }

      if (!(await this.storeCredentialsFromProfile(login.profilePath))) {
        throw new Error('O Legendary terminou sem salvar uma sessão Epic.');
      }
      await this.persistNonSecretCache(login.profilePath);
      return { connected: true };
    } catch (error) {
      if (!login.cancelled) {
        this.loginError = error instanceof Error ? error.message : 'O login Epic falhou.';
      }
      login.abortController.abort();
      if (login.child.exitCode === null) {
        await this.killChild(login.child);
        await login.exitPromise;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      await this.cleanupProfile(login.profilePath);
      this.login = null;
      this.busy = false;
    }
  }

  async cancelLogin() {
    const login = this.login;
    if (!login) {
      return;
    }
    if (this.loginCompletion) {
      this.loginError = null;
      login.cancelled = true;
      login.abortController.abort();
      await this.killChild(login.child);
      await this.loginCompletion.catch(() => {});
      return;
    }
    this.login = null;
    this.loginError = null;
    login.cancelled = true;
    login.abortController.abort();
    await this.killChild(login.child);
    await login.exitPromise;
    await this.cleanupProfile(login.profilePath);
    this.busy = false;
  }

  // No Windows, o Legendary roda em um processo filho do que foi aberto. Encerrar só o
  // primeiro deixaria o outro trabalhando e segurando os arquivos.
  async killChild(child) {
    if (this.platform !== 'win32') {
      child.kill();
    } else if (child.pid && child.exitCode === null) {
      await killWindowsProcesses([child.pid], { force: true });
    }
  }

  async run(args) {
    const output = await this.runCommands([args]);
    return output[0];
  }

  async waitForCommands() {
    while (this.commandOperation) {
      await this.commandOperation.catch(() => {});
    }
  }

  async runCommands(commands, options = {}) {
    await this.waitForCommands();
    if (this.busy) {
      throw new Error('Outra operação Epic já está em andamento.');
    }
    this.busy = true;
    const operation = this.executeCommands(commands, options);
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

  // "onStep" roda antes do primeiro comando e depois de cada um, com o perfil ainda montado.
  async executeCommands(commands, { readResult, describeFailure, onStep, env }) {
    let profilePath;
    let commandError;
    try {
      profilePath = await this.prepareProfile({ restoreCredentials: true });
      const binaryPath = await this.getBinaryPath();
      const outputs = [];
      await onStep?.(profilePath, 0);
      for (const args of commands) {
        try {
          outputs.push(
            await execFileAsync(binaryPath, args, {
              cwd: profilePath,
              env: { ...process.env, ...env, LEGENDARY_CONFIG_PATH: profilePath },
              timeout: 180000,
              maxBuffer: 32 * 1024 * 1024,
              windowsHide: true,
            }),
          );
        } catch (error) {
          commandError = { command: args[0], error };
          break;
        }
        await onStep?.(profilePath, outputs.length);
      }
      await this.storeCredentialsFromProfile(profilePath);
      const stdout = outputs.map((result) => result.stdout);
      const result =
        readResult && !commandError
          ? await readResult(
              stdout,
              profilePath,
              outputs.map((output) => output.stderr),
            )
          : stdout;
      await this.persistNonSecretCache(profilePath);
      if (commandError) {
        if (describeFailure) {
          throw new Error(describeFailure(commandError.error.stderr ?? ''));
        }
        throw new Error(
          `O Legendary falhou ao executar ${commandError.command} (código ${commandError.error.code ?? 'desconhecido'}).`,
        );
      }
      return result;
    } finally {
      await this.cleanupProfile(profilePath);
    }
  }

  async runGameCommand(args, reportProgress) {
    if (this.activeGameOperation) {
      throw new Error('Outra operação Epic já está em andamento.');
    }
    const state = { child: null, cancelled: false, ownsProcessGroup: false };
    this.activeGameOperation = state;
    const operation = this.startGameCommand(args, reportProgress, state);
    this.gameOperation = operation;
    try {
      return await operation;
    } finally {
      this.gameOperation = null;
      this.activeGameOperation = null;
    }
  }

  async startGameCommand(args, reportProgress, state) {
    await this.waitForCommands();
    if (state.cancelled) {
      return { cancelled: true };
    }
    if (this.busy) {
      throw new Error('Outra operação Epic já está em andamento.');
    }
    this.busy = true;
    try {
      return await this.executeGameCommand(args, reportProgress, state);
    } finally {
      this.busy = false;
    }
  }

  async executeGameCommand(args, reportProgress, state) {
    let profilePath;
    try {
      // Desinstalar é uma operação local e funciona sem conta conectada.
      const isInstall = args[0] === 'install';
      profilePath = await this.prepareProfile({ restoreCredentials: isInstall });
      const binaryPath = await this.getBinaryPath();
      if (state.cancelled) {
        return { cancelled: true };
      }
      // O download roda em processos filhos do Legendary. Um grupo próprio permite
      // interromper todos eles, como o Ctrl+C faz no terminal.
      state.ownsProcessGroup = isInstall && this.platform !== 'win32';
      const child = spawn(binaryPath, args, {
        cwd: profilePath,
        env: { ...process.env, LEGENDARY_CONFIG_PATH: profilePath },
        stdio: isInstall ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'ignore', 'ignore'],
        detached: state.ownsProcessGroup,
        windowsHide: true,
      });
      state.child = child;

      let output = '';
      let lastPercent = null;
      const collectOutput = (chunk) => {
        output = `${output}${chunk}`.slice(-16384);
        const percent = parseInstallPercent(output);
        if (percent !== null && percent !== lastPercent) {
          lastPercent = percent;
          reportProgress({ percent });
        }
      };
      if (isInstall) {
        child.stdout.setEncoding('utf8').on('data', collectOutput);
        child.stderr.setEncoding('utf8').on('data', collectOutput);
      }

      const result = await new Promise((resolve) => {
        child.once('error', (error) => resolve({ error }));
        child.once('close', (code, signal) => resolve({ code, signal }));
      });
      clearTimeout(state.killTimer);

      // Mesmo em falha ou cancelamento o Legendary pode ter renovado a sessão e
      // salvo o ponto de retomada do download.
      const succeeded = !state.cancelled && !result.error && result.code === 0;
      try {
        await this.storeCredentialsFromProfile(profilePath);
        await this.persistNonSecretCache(profilePath);
      } catch (error) {
        if (succeeded) {
          throw error;
        }
        console.error('Não foi possível preservar o estado do Legendary.', error);
      }

      if (state.cancelled) {
        return { cancelled: true };
      }
      if (isInstall) {
        // O Legendary também termina com código 0 em alguns casos sem instalar.
        if (!succeeded || !(await this.isInstalled(profilePath, args[1]))) {
          throw new Error(describeInstallFailure(output));
        }
      } else if (!succeeded || (await this.isInstalled(profilePath, args[1]))) {
        throw new Error('Não foi possível desinstalar o jogo Epic.');
      }
      return { cancelled: false };
    } finally {
      await this.cleanupProfile(profilePath);
    }
  }

  async isInstalled(profilePath, appName) {
    return (await this.getInstalledAppNames(profilePath)).includes(appName);
  }

  async getInstalledAppNames(directory = this.cacheDirectory) {
    try {
      return Object.keys(
        JSON.parse(await readFile(path.join(directory, 'installed.json'), 'utf8')),
      );
    } catch (error) {
      if (error.code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  async cancelGameOperation() {
    const state = this.activeGameOperation;
    if (!state) {
      return;
    }
    if (!state.cancelled) {
      state.cancelled = true;
      this.signalGameProcess(state, 'SIGINT');
      state.killTimer = setTimeout(
        () => this.signalGameProcess(state, 'SIGKILL'),
        CANCEL_TIMEOUT_MS,
      );
    }
    await this.gameOperation?.catch(() => {});
    clearTimeout(state.killTimer);
  }

  signalGameProcess({ child, ownsProcessGroup }, signal) {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    if (this.platform === 'win32') {
      // O Windows não tem um Ctrl+C para enviar; o Legendary retoma pelo que já baixou.
      void this.killChild(child).catch((error) =>
        console.error('Não foi possível interromper o Legendary.', error),
      );
      return;
    }
    if (!ownsProcessGroup) {
      child.kill(signal);
      return;
    }
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== 'ESRCH') {
        throw error;
      }
    }
  }

  async disconnect() {
    if (this.busy) {
      throw new Error('Encerre a operação Epic em andamento antes de desconectar.');
    }
    await rm(this.credentialsPath, { force: true });
    this.loginError = null;
  }

  async getStatus() {
    await this.assertSecureStorage();
    let connected = false;
    try {
      await readFile(this.credentialsPath);
      connected = true;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
    const loginError = this.login ? null : this.loginError;
    if (!this.login) {
      this.loginError = null;
    }
    return {
      connected,
      loginInProgress: Boolean(this.login),
      loginError,
    };
  }

  async close() {
    await this.cancelGameOperation();
    await this.cancelLogin();
    if (this.loginCompletion) {
      await this.loginCompletion;
    }
    if (this.commandOperation) {
      await this.commandOperation;
    }
  }
}

module.exports = {
  LegendarySession,
  getSilentBrowser,
};
