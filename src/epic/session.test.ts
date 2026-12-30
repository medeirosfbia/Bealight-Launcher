import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { LegendarySession } = require('./session.js') as {
  LegendarySession: new (options: {
    userDataPath: string;
    safeStorage: object;
    getBinaryPath: () => Promise<string>;
  }) => {
    assertSecureStorage: () => Promise<void>;
    prepareProfile: (options: { restoreCredentials: boolean }) => Promise<string>;
    storeCredentialsFromProfile: (profile: string) => Promise<boolean>;
    persistNonSecretCache: (profile: string) => Promise<void>;
    runGameCommand: (
      args: string[],
      reportProgress: (progress: { percent: number }) => void,
    ) => Promise<{ cancelled: boolean }>;
    cancelGameOperation: () => Promise<void>;
    disconnect: () => Promise<void>;
    getBinaryPath: () => Promise<string>;
    storageDirectory: string;
    cacheDirectory: string;
    credentialsPath: string;
    beginLogin: (
      openAuthorizationWindow: (signal: AbortSignal) => Promise<string>,
    ) => Promise<{ loginStarted: boolean }>;
    getStatus: () => Promise<{
      connected: boolean;
      loginInProgress: boolean;
      loginError: string | null;
    }>;
    loginCompletion: Promise<{ connected: boolean }> | null;
  };
};

function createSession() {
  const userDataPath = mkdtempSync(path.join(tmpdir(), 'biblioteca-epic-login-'));
  const profilePath = path.join(userDataPath, 'profile');
  const binaryPath = path.join(userDataPath, 'legendary-mock');
  const argsPath = path.join(userDataPath, 'arguments.json');
  const receivedCodePath = path.join(userDataPath, 'received-code.txt');
  mkdirSync(profilePath);
  writeFileSync(
    binaryPath,
    `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
fs.writeFileSync(process.env.EPIC_LOGIN_TEST_ARGS, JSON.stringify(process.argv.slice(2)));
fs.writeFileSync(process.env.EPIC_LOGIN_TEST_ARGS + '.browser', process.env.BROWSER ?? '');
process.stdout.write('Please enter authorizationCode: ');
process.stdin.once('data', (code) => {
  fs.writeFileSync(process.env.EPIC_LOGIN_TEST_CODE, code);
  fs.writeFileSync(path.join(process.env.LEGENDARY_CONFIG_PATH, 'user.json'), JSON.stringify({ refresh_token: 'test-session' }));
});
`,
    { mode: 0o700 },
  );
  chmodSync(binaryPath, 0o700);

  const session = new LegendarySession({
    userDataPath,
    safeStorage: {},
    getBinaryPath: async () => binaryPath,
  });
  session.assertSecureStorage = async () => {};
  session.prepareProfile = async () => profilePath;
  session.storeCredentialsFromProfile = async () => true;
  session.persistNonSecretCache = async () => {};
  process.env.EPIC_LOGIN_TEST_ARGS = argsPath;
  process.env.EPIC_LOGIN_TEST_CODE = receivedCodePath;
  return { session, userDataPath, argsPath, receivedCodePath };
}

describe.skipIf(process.platform === 'win32')('Epic login code handoff', () => {
  it('captures the browser response and sends the code only to Legendary stdin', async () => {
    const { session, userDataPath, argsPath, receivedCodePath } = createSession();
    try {
      const requestAuthorizationCode = async () => 'internal-test-code';
      await expect(session.beginLogin(requestAuthorizationCode)).resolves.toEqual({
        loginStarted: true,
      });
      const completion = session.loginCompletion;
      expect(completion).not.toBeNull();
      await expect(completion).resolves.toEqual({ connected: true });
      expect(JSON.parse(readFileSync(argsPath, 'utf8'))).toEqual([
        'auth',
        '--disable-webview',
      ]);
      expect(readFileSync(receivedCodePath, 'utf8')).toBe('internal-test-code\n');
      // Um comando que falha faria o Legendary abrir o navegador do sistema.
      expect(readFileSync(`${argsPath}.browser`, 'utf8')).toBe('/bin/true');
    } finally {
      delete process.env.EPIC_LOGIN_TEST_ARGS;
      delete process.env.EPIC_LOGIN_TEST_CODE;
      rmSync(userDataPath, { recursive: true, force: true });
    }
  });
});

describe.skipIf(process.platform === 'win32')('Epic game operations', () => {
  function useInstallMock(
    { session, userDataPath }: ReturnType<typeof createSession>,
    body: string,
  ) {
    const binaryPath = path.join(userDataPath, 'legendary-game-mock');
    writeFileSync(
      binaryPath,
      `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const profile = process.env.LEGENDARY_CONFIG_PATH;
${body}
`,
      { mode: 0o700 },
    );
    session.getBinaryPath = async () => binaryPath;
  }

  const installArgs = ['install', 'test-game', '--yes', '--skip-sdl', '--skip-dlcs'];

  it('reports only download progress and confirms the installation', async () => {
    const context = createSession();
    useInstallMock(
      context,
      `fs.writeFileSync(path.join(profile, 'installed.json'), JSON.stringify({ 'test-game': {} }));
process.stderr.write('[cli] INFO: Download size: 1.00 MiB (Compression savings: 30.5%)\\n');
process.stderr.write('[DLManager] INFO: = Progress: 42.50% (1/2), Running for 00:00:01\\n');`,
    );
    const progress: Array<{ percent: number }> = [];
    try {
      await expect(
        context.session.runGameCommand(installArgs, (value) => progress.push(value)),
      ).resolves.toEqual({ cancelled: false });
      expect(progress).toEqual([{ percent: 42.5 }]);
    } finally {
      rmSync(context.userDataPath, { recursive: true, force: true });
    }
  });

  it.each([
    [
      "process.stdout.write(' ! Failure: Not enough available disk space! 3.00 GiB < 5.00 GiB\\n'); process.exitCode = 1;",
      'há 3.00 GiB livres e a instalação precisa de 5.00 GiB',
    ],
    [
      "process.stderr.write('[cli] ERROR: The selected title has to be installed via a third-party store: The EA App\\n');",
      'outra loja: The EA App',
    ],
    ["process.stderr.write('EOFError: EOF when reading a line\\n'); process.exitCode = 1;", 'EOFError'],
    ['', 'sem informar o motivo'],
  ])('explains why an installation did not happen: %s', async (body, message) => {
    const context = createSession();
    useInstallMock(context, body);
    try {
      await expect(context.session.runGameCommand(installArgs, () => {})).rejects.toThrow(message);
    } finally {
      rmSync(context.userDataPath, { recursive: true, force: true });
    }
  });

  it('cancels the download workers together with Legendary', async () => {
    const context = createSession();
    useInstallMock(
      context,
      `const worker = require('node:child_process').spawn('sleep', ['60'], { stdio: 'inherit' });
fs.writeFileSync(path.join(path.dirname(profile), 'worker.pid'), String(worker.pid));
process.stderr.write('Progress: 1.00%\\n');
process.on('SIGINT', () => {});
worker.on('exit', () => process.exit(0));`,
    );
    try {
      const operation = context.session.runGameCommand(installArgs, () => {
        void context.session.cancelGameOperation();
      });
      await expect(operation).resolves.toEqual({ cancelled: true });
      const workerPid = Number(readFileSync(path.join(context.userDataPath, 'worker.pid'), 'utf8'));
      expect(() => process.kill(workerPid, 0)).toThrow();
    } finally {
      rmSync(context.userDataPath, { recursive: true, force: true });
    }
  });

  it('disconnects credentials without deleting the local library cache', async () => {
    const { session, userDataPath } = createSession();
    mkdirSync(session.storageDirectory, { recursive: true });
    mkdirSync(session.cacheDirectory, { recursive: true });
    writeFileSync(session.credentialsPath, 'encrypted-credentials');
    writeFileSync(path.join(session.cacheDirectory, 'catalog.json'), 'local-catalog');

    try {
      await session.disconnect();
      expect(() => readFileSync(session.credentialsPath)).toThrow();
      expect(readFileSync(path.join(session.cacheDirectory, 'catalog.json'), 'utf8')).toBe(
        'local-catalog',
      );
    } finally {
      rmSync(userDataPath, { recursive: true, force: true });
    }
  });
});
