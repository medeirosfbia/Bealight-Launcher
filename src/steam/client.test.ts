import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { openSteamInBackground } = require('./client.js');

const url = 'steam://rungameid/10';
let root: string;

function addCommand(directory: string, name: string) {
  mkdirSync(path.join(root, directory), { recursive: true });
  writeFileSync(
    path.join(root, directory, name),
    `#!/bin/sh\nprintf '%s ' ${name} "$@" > "${root}/output"\n`,
    { mode: 0o755 },
  );
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'steam-client-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it.skipIf(process.platform !== 'linux')('starts Steam silently, preferring the Bazzite command', async () => {
  addCommand('a', 'steam');
  addCommand('b', 'bazzite-steam');
  const env = { PATH: `${root}/a:${root}/b` };

  expect(await openSteamInBackground(url, { platform: 'linux', env })).toBe(true);
  await vi.waitFor(() =>
    expect(readFileSync(path.join(root, 'output'), 'utf8')).toBe(`bazzite-steam -silent ${url} `),
  );
});

it('leaves the address to the system when there is no Steam command', async () => {
  expect(await openSteamInBackground(url, { platform: 'linux', env: { PATH: root } })).toBe(false);
  expect(await openSteamInBackground(url, { platform: 'win32' })).toBe(false);
});
