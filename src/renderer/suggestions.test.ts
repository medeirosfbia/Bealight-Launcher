import { expect, it } from 'vitest';
import { describePlay, drawSuggestions } from './suggestions';
import { NO_LABEL, type Game } from './types';

const now = Date.parse('2026-12-30T12:00:00Z');
let nextId = 1;

function createGame(title: string, change: Partial<Game> = {}): Game {
  const copy = {
    id: nextId++,
    platform: 'steam',
    title,
    installed: 1,
    favorite: 0,
    skip_suggestion: 0,
    categories: [],
    collections: [],
    playtime_minutes: 0,
    last_played_at: null,
    last_launched_at: null,
    ...change,
  } as Game;
  return { ...copy, copies: change.copies ?? [copy] };
}

const unplayed = createGame('Novo');
const old = createGame('Antigo', {
  playtime_minutes: 400,
  last_played_at: '2026-07-01T12:00:00Z',
});
const current = createGame('Atual', {
  playtime_minutes: 90,
  last_played_at: '2026-12-29T12:00:00Z',
});
const remote = createGame('Baixar', { installed: 0 });
const skipped = createGame('Pulado', { skip_suggestion: 1 });
const games = [unplayed, old, current, remote, skipped, createGame('Jogo (Beta)')];

const draw = (situation: 'any' | 'new' | 'resume', installedOnly: boolean) =>
  drawSuggestions(games, { ...NO_LABEL, situation, installedOnly }, () => 0.5, now).map((game) => game.title);

it('respeita a situação, a instalação e o que a pessoa não quer ver', () => {
  expect(draw('new', true)).toEqual(['Novo']);
  expect(draw('new', false).sort()).toEqual(['Baixar', 'Novo']);
  expect(draw('resume', false)).toEqual(['Antigo']);
  // Com a mesma sorte, o jogo de ontem fica por último.
  expect(draw('any', true)).toEqual(['Novo', 'Antigo', 'Atual']);
});

it('sugere só dentro da categoria ou da coleção escolhida', () => {
  const puzzle = createGame('Enigma', { categories: ['puzzle'] });
  const picked = createGame('Escolhido', { collections: [7] });
  const drawIn = (label: object) =>
    drawSuggestions([unplayed, puzzle, picked], {
      ...NO_LABEL,
      situation: 'any',
      installedOnly: true,
      ...label,
    }).map((game) => game.title);

  expect(drawIn({ category: 'puzzle' })).toEqual(['Enigma']);
  expect(drawIn({ collection: 7 })).toEqual(['Escolhido']);
});

it('considera o que foi jogado em qualquer cópia', () => {
  const epic = createGame('Duplo', { platform: 'epic', playtime_minutes: null });
  const game = { ...epic, copies: [...epic.copies, ...old.copies] };

  expect(
    drawSuggestions([game], { ...NO_LABEL, situation: 'new', installedOnly: true }),
  ).toEqual([]);
  expect(describePlay(game, now)).toBe('Você jogou 6,7 h, a última vez há 6 meses');
});

it('só afirma que o jogo nunca foi aberto quando a loja informa', () => {
  expect(describePlay(unplayed, now)).toBe('Você nunca abriu este jogo');
  expect(describePlay(createGame('Epic', { platform: 'epic', playtime_minutes: null }), now)).toBe(
    'Sem registro de que você já jogou',
  );
  expect(
    describePlay(createGame('Aberto', { last_launched_at: '2026-12-29T10:00:00Z' }), now),
  ).toBe('Aberto ontem');
  expect(
    describePlay(createGame('Velho', { last_launched_at: '2025-11-29T10:00:00Z' }), now),
  ).toBe('Aberto há 1 ano');
});

it('conta quem tem nota como já jogado e deixa retomar mesmo um jogo recente', () => {
  const noted = createGame('Epic', { platform: 'epic', playtime_minutes: null, note: 'fase 2' });
  const recent = createGame('Recente', {
    playtime_minutes: 90,
    last_played_at: '2026-12-29T12:00:00Z',
    note: 'fase 4',
  });
  const drawNoted = (situation: 'new' | 'resume') =>
    drawSuggestions(
      [noted, recent],
      { ...NO_LABEL, situation, installedOnly: true },
      () => 0.5,
      now,
    ).map((game) => game.title);

  expect(drawNoted('new')).toEqual([]);
  expect(drawNoted('resume')).toEqual(['Epic', 'Recente']);
  expect(describePlay(noted, now)).toBe('Você anotou onde parou');
});
