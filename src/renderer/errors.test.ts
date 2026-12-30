import { describe, expect, it } from 'vitest';
import { getErrorMessage } from './errors';

describe('error messages', () => {
  it('removes the prefix Electron adds to remote errors', () => {
    expect(
      getErrorMessage(
        new Error("Error invoking remote method 'epic:installGame': Error: Falta espaço."),
        'Falhou.',
      ),
    ).toBe('Falta espaço.');
    expect(getErrorMessage(new Error('Falta espaço.'), 'Falhou.')).toBe('Falta espaço.');
    expect(getErrorMessage('?', 'Falhou.')).toBe('Falhou.');
  });
});
