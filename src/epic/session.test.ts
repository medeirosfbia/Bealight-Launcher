import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { extractAuthorizationCode, LegendarySession } = require('./session.js') as {
  extractAuthorizationCode: (input: string) => string;
  LegendarySession: new (options: {
    userDataPath: string;
    safeStorage: object;
    getBinaryPath: () => Promise<string>;
  }) => {
    assertSecureStorage: () => Promise<void>;
    prepareProfile: (options: { restoreCredentials: boolean }) => Promise<string>;
    beginLogin: (openExternal: (url: string) => Promise<void>) => Promise<unknown>;
    runCommands: (commands: string[][]) => Promise<string[]>;
    busy: boolean;
  };
};

describe('Epic authorization code handling', () => {
  it('accepts a raw code or the JSON response copied from Epic', () => {
    expect(extractAuthorizationCode('  sample-code  ')).toBe('sample-code');
    expect(extractAuthorizationCode('{"authorizationCode":"sample-code"}')).toBe(
      'sample-code',
    );
  });

  it('rejects malformed, empty, multiline, and oversized values', () => {
    expect(() => extractAuthorizationCode('{"invalid":true}')).toThrow(
      'código de autorização da Epic é inválido',
    );
    expect(() => extractAuthorizationCode('{invalid')).toThrow(
      'JSON válido da Epic',
    );
    expect(() => extractAuthorizationCode('code\nother')).toThrow(
      'código de autorização da Epic é inválido',
    );
    expect(() => extractAuthorizationCode('a'.repeat(4097))).toThrow(
      'código de autorização da Epic é inválido',
    );
  });
});

describe('Epic session operation lifecycle', () => {
  it('prevents overlapping operations and cleans up when Legendary cannot start', async () => {
    const userDataPath = mkdtempSync(path.join(tmpdir(), 'biblioteca-epic-session-'));
    const profilePath = path.join(userDataPath, 'profile');
    mkdirSync(profilePath);
    try {
      const session = new LegendarySession({
        userDataPath,
        safeStorage: {},
        getBinaryPath: async () => path.join(userDataPath, 'missing-legendary'),
      });
      let releaseSecureStorage!: () => void;
      session.assertSecureStorage = () =>
        new Promise<void>((resolve) => {
          releaseSecureStorage = resolve;
        });
      session.prepareProfile = async () => profilePath;

      const login = session.beginLogin(async () => {});
      await expect(session.runCommands([])).rejects.toThrow(
        'Outra operação Epic já está em andamento.',
      );

      releaseSecureStorage();
      await expect(login).rejects.toThrow('Não foi possível iniciar o Legendary.');
      expect(session.busy).toBe(false);
    } finally {
      rmSync(userDataPath, { recursive: true, force: true });
    }
  });
});
