import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  isEpicAuthorizationRedirect,
  parseEpicAuthorizationResponse,
} = require('./authorization.js') as {
  isEpicAuthorizationRedirect: (url: string) => boolean;
  parseEpicAuthorizationResponse: (body: string) => string;
};

describe('Epic browser login response', () => {
  it('recognizes only the HTTPS Epic authorization callback', () => {
    expect(
      isEpicAuthorizationRedirect(
        'https://www.epicgames.com/id/api/redirect?responseType=code',
      ),
    ).toBe(true);
    expect(
      isEpicAuthorizationRedirect(
        'http://www.epicgames.com/id/api/redirect?responseType=code',
      ),
    ).toBe(false);
    expect(
      isEpicAuthorizationRedirect(
        'https://example.test/id/api/redirect?responseType=code',
      ),
    ).toBe(false);
    expect(
      isEpicAuthorizationRedirect(
        'https://www.epicgames.com/id/api/redirect?responseType=token',
      ),
    ).toBe(false);
  });

  it('extracts a valid code from the Epic response without exposing the full response', () => {
    expect(
      parseEpicAuthorizationResponse(
        '{"warning":"Do not share this code","authorizationCode":"one-time-code"}',
      ),
    ).toBe('one-time-code');
    expect(() => parseEpicAuthorizationResponse('{"warning":"No code"}')).toThrow(
      'código de autorização válido',
    );
  });
});
