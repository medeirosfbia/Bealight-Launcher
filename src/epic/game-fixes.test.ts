import { mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { getGameComponents } = require('./game-fixes.js');

const fixes = {
  epic: {
    Quail: { title: '20XX', winetricks: ['d3dcompiler_47'] },
    Bad: { winetricks: ['--force', '../evil', 'a b', 7, 'vcrun2022'] },
    Env: { envVariables: { LD_PRELOAD: 'x' } },
  },
};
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
    await expect(getGameComponents(directory, 'Quail', fetchImpl)).resolves.toEqual([
      'd3dcompiler_47',
    ]);
    await expect(getGameComponents(directory, 'Bad', fetchImpl)).resolves.toEqual(['vcrun2022']);
    for (const name of ['Env', 'Unknown', 'constructor']) {
      await expect(getGameComponents(directory, name, fetchImpl)).resolves.toEqual([]);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('uses the old list, or none, when the network fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const offline = async () => {
      throw new Error('offline');
    };
    await expect(getGameComponents(directory, 'Quail', offline)).resolves.toEqual([]);
    await getGameComponents(directory, 'Quail', async () => Response.json(fixes));
    utimesSync(path.join(directory, 'epic/known-fixes.json'), 0, 0);
    await expect(getGameComponents(directory, 'Quail', offline)).resolves.toEqual([
      'd3dcompiler_47',
    ]);
  });
});
