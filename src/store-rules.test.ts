import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { chooseWindowAction, getStore, parseBounds } = require('./store-rules.js');

describe('embedded stores', () => {
  const store = getStore('epic');

  it.each([
    ['https://store.epicgames.com/p/game', 'foreground-tab', 'same-view'],
    ['https://epicgames.com.evil.test/', 'foreground-tab', 'browser'],
    ['https://example.test/', 'background-tab', 'browser'],
    ['https://www.paypal.com/checkout', 'new-window', 'popup'],
    ['about:blank', 'new-window', 'popup'],
    ['http://store.epicgames.com/', 'foreground-tab', 'deny'],
    ['file:///etc/passwd', 'new-window', 'deny'],
    ['steam://run/1', 'foreground-tab', 'deny'],
  ])('opens %s (%s) as %s', (url, disposition, action) => {
    expect(chooseWindowAction({ url, disposition }, store)).toBe(action);
  });

  it('accepts only known stores and valid areas', () => {
    expect(() => getStore('https://example.test')).toThrow('Loja inválida');
    expect(parseBounds({ x: 224, y: 61, width: 100.4, height: 50 }, 1.5)).toEqual({
      x: 336,
      y: 92,
      width: 151,
      height: 75,
    });
    expect(() => parseBounds({ x: 0, y: 0, width: -1, height: 1 }, 1)).toThrow('inválida');
    expect(() => parseBounds(null, 1)).toThrow('inválida');
  });
});
