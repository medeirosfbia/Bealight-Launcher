import { mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { getGameFixes } = require('./game-fixes.js');

const fixes = {
  epic: {
    Quail: { title: '20XX', winetricks: ['d3dcompiler_47'] },
    Bad: { winetricks: ['--force', '../evil', 'a b', 7, 'vcrun2022'],
      runInPrefix: ['EOS/Installer.exe', '../evil.exe', '/bin/evil.exe', 'C:\\evil.exe', '--x'],
      envVariables: { USE_FAKE_EPIC_EXE: '0' },
    },
    GTA: { envVariables: { USE_FAKE_EPIC_EXE: true } },
    Env: { envVariables: { LD_PRELOAD: 'x' } },
  },
};
const none = { components: [], setupPrograms: [], fakeLauncher: false };
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'biblioteca-fixes-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('Known game fixes', () => {
  it('reads valid component names and caches the list', async () => {
    const fetchImpl = vi.fn(async () => Response.json(fixes));
    await expect(getGameFixes(directory, 'Quail', fetchImpl)).resolves.toMatchObject({
      components: ['d3dcompiler_47'],
    });
    await expect(getGameFixes(directory, 'Bad', fetchImpl)).resolves.toEqual({
      components: ['vcrun2022'],
      setupPrograms: ['EOS/Installer.exe'],
      fakeLauncher: false,
    });
    expect((await getGameFixes(directory, 'GTA', fetchImpl)).fakeLauncher).toBe(true);
    for (const name of ['Env', 'Unknown', 'constructor']) {
      await expect(getGameFixes(directory, name, fetchImpl)).resolves.toEqual(none);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('uses the old list, or none, when the network fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const offline = async () => {
      throw new Error('offline');
    };
    await expect(getGameFixes(directory, 'Quail', offline)).resolves.toEqual(none);
    await getGameFixes(directory, 'Quail', async () => Response.json(fixes));
    utimesSync(path.join(directory, 'epic/known-fixes.json'), 0, 0);
    await expect(getGameFixes(directory, 'Quail', offline)).resolves.toMatchObject({
      components: ['d3dcompiler_47'],
    });
  });
});
