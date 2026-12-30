import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { getAssetName } = require('./legendary.js') as {
  getAssetName: (platform: string, architecture: string) => string;
};

describe('Legendary asset selection', () => {
  it('selects the official release asset for each supported OS and architecture', () => {
    expect(getAssetName('linux', 'x64')).toBe('legendary_linux_x64');
    expect(getAssetName('linux', 'arm64')).toBe('legendary_linux_arm64');
    expect(getAssetName('win32', 'x64')).toBe('legendary_windows_x64.exe');
    expect(getAssetName('darwin', 'arm64')).toBe('legendary_macOS_arm64');
  });

  it('rejects unsupported OS and architecture combinations', () => {
    expect(() => getAssetName('linux', 'ia32')).toThrow(
      'Legendary não tem binário suportado para linux/ia32.',
    );
  });
});
