import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { ensureFakeLauncher, quoteArgument } = require('./fake-launcher.js');
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'biblioteca-fake-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('Fake Epic launcher', () => {
  it('downloads once, checks the digest and replaces a changed file', async () => {
    const digest = createHash('sha256').update('program').digest('hex');
    const fetchImpl = vi.fn(async () => new Response('program'));
    const file = await ensureFakeLauncher(directory, { fetchImpl, digest });
    await ensureFakeLauncher(directory, { fetchImpl, digest });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    writeFileSync(file, 'changed');
    await ensureFakeLauncher(directory, { fetchImpl, digest });
    expect(readFileSync(file, 'utf8')).toBe('program');
  });

  it('refuses a file with another digest', async () => {
    await expect(
      ensureFakeLauncher(directory, { fetchImpl: async () => new Response('evil') }),
    ).rejects.toThrow('SHA-256');
    expect(existsSync(path.join(directory, 'epic/fake-launcher/EpicGamesLauncher.exe'))).toBe(false);
  });

  it('quotes only the arguments that need it', () => {
    expect(['-a=1', 'Foo Bar', '', 'a "b"', 'C:\\a b\\'].map(quoteArgument)).toEqual([
      '-a=1',
      '"Foo Bar"',
      '""',
      '"a \\"b\\""',
      '"C:\\a b\\\\"',
    ]);
  });
});
