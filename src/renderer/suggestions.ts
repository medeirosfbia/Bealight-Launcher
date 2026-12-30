import { formatPlaytime } from './format';
import { isSteam, type Game, type LabelFilter } from './types';

export type Situation = 'any' | 'new' | 'resume';

export interface SuggestionFilter extends LabelFilter {
  situation: Situation;
  installedOnly: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_MS = 14 * DAY_MS;
// Versões de teste que a Epic lista como jogos.
const TEST_VERSION = /beta\)?$|public test|playtest|test server/i;

// O que se sabe de quanto e quando a pessoa jogou, somando as cópias.
export function getPlay(game: Game) {
  const minutes = game.copies.reduce((total, copy) => total + (copy.playtime_minutes ?? 0), 0);
  const lastPlayedAt =
    game.copies
      .flatMap((copy) => [copy.last_played_at, copy.last_launched_at])
      .filter((date): date is string => Boolean(date))
      .sort()
      .at(-1) ?? null;
  return { minutes, lastPlayedAt, played: minutes > 0 || lastPlayedAt !== null || Boolean(game.note) };
}

function getWeight(game: Game, filter: SuggestionFilter, now: number) {
  const { situation, installedOnly, category, collection } = filter;
  const { played, lastPlayedAt } = getPlay(game);
  const recent = lastPlayedAt !== null && now - Date.parse(lastPlayedAt) < RECENT_MS;
  if (
    game.skip_suggestion === 1 ||
    TEST_VERSION.test(game.title) ||
    (category !== null && !game.categories.includes(category)) ||
    (collection !== null && !game.collections.includes(collection)) ||
    (installedOnly && game.installed !== 1) ||
    (situation === 'new' && played) ||
    (situation === 'resume' && (!played || (recent && !game.note)))
  ) {
    return 0;
  }
  // Quem anotou onde parou pretende voltar.
  const noted = game.note ? 2 : 1;
  return (game.favorite === 1 ? 3 : 1) * noted * (played ? 1 : 1.5) * (recent ? 0.2 : 1);
}

// Sorteia a ordem de todos os jogos que servem; os de maior peso tendem a sair antes.
export function drawSuggestions(
  games: Game[],
  filter: SuggestionFilter,
  random: () => number = Math.random,
  now = Date.now(),
): Game[] {
  return games
    .map((game) => ({ game, weight: getWeight(game, filter, now) }))
    .filter(({ weight }) => weight > 0)
    .map(({ game, weight }) => ({ game, order: -Math.log(1 - random()) / weight }))
    .sort((first, second) => first.order - second.order)
    .map(({ game }) => game);
}

function formatSince(date: string, now: number): string {
  const days = Math.floor((now - Date.parse(date)) / DAY_MS);
  const relative = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  if (days < 1) {
    return 'hoje';
  }
  if (days < 30) {
    return relative.format(-days, 'day');
  }
  // “A última vez há 1 ano” se lê melhor que “a última vez ano passado”.
  const exact = new Intl.RelativeTimeFormat('pt-BR');
  return days < 365
    ? exact.format(-Math.floor(days / 30), 'month')
    : exact.format(-Math.floor(days / 365), 'year');
}

export function describePlay(game: Game, now = Date.now()): string {
  const { minutes, lastPlayedAt, played } = getPlay(game);
  if (!played) {
    // Só a Steam informa que um jogo nunca foi aberto.
    return game.copies.every((copy) => isSteam(copy) && copy.playtime_minutes !== null)
      ? 'Você nunca abriu este jogo'
      : 'Sem registro de que você já jogou';
  }
  const since = lastPlayedAt && formatSince(lastPlayedAt, now);
  if (minutes === 0 && !since) {
    return 'Você anotou onde parou';
  }
  if (minutes === 0) {
    return `Aberto ${since}`;
  }
  return since
    ? `Você jogou ${formatPlaytime(minutes)}, a última vez ${since}`
    : `Você jogou ${formatPlaytime(minutes)}`;
}
