import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { getExternalLinkUrl } = require('./external-links.js') as {
  getExternalLinkUrl: (linkId: unknown) => string;
};

describe('external links', () => {
  it('resolves the known Legendary source link', () => {
    expect(getExternalLinkUrl('legendary-source')).toBe(
      'https://github.com/legendary-gl/legendary',
    );
  });

  it.each([
    'https://github.com/legendary-gl/legendary',
    'https://example.test',
    'file:///etc/passwd',
    '__proto__',
    '',
    undefined,
    null,
    { toString: () => 'legendary-source' },
  ])('rejects anything that is not a known link id: %j', (input) => {
    expect(() => getExternalLinkUrl(input)).toThrow('Link externo não permitido.');
  });
});
