import { expect, it } from 'vitest';
import { getToastDuration } from './Toasts';

it('keeps errors and long texts on screen for longer', () => {
  const success = getToastDuration({ kind: 'success', text: 'Pronto.' });
  expect(getToastDuration({ kind: 'error', text: 'Falhou.' })).toBeGreaterThan(success);
  expect(getToastDuration({ kind: 'success', text: 'a'.repeat(300) })).toBeGreaterThan(success);
});
