import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { keepExistingProfile } = require('./profile.js');

it('keeps the folder and the key name of whoever used the app before the new name', () => {
  const appData = mkdtempSync(path.join(tmpdir(), 'oneshelf-profile-'));
  const app = { getPath: () => appData, setName: vi.fn(), setPath: vi.fn() };
  try {
    keepExistingProfile(app);
    expect(app.setPath).not.toHaveBeenCalled();
    const previous = path.join(appData, 'Biblioteca Unificada');
    mkdirSync(previous);
    writeFileSync(path.join(previous, 'biblioteca.db'), '');
    keepExistingProfile(app);
    expect(app.setName).toHaveBeenCalledWith('Biblioteca Unificada');
    expect(app.setPath).toHaveBeenCalledWith('userData', previous);
  } finally {
    rmSync(appData, { recursive: true, force: true });
  }
});
