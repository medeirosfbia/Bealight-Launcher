import { expect, it } from 'vitest';

const { groupGames } = require('./game-groups.js');

function group(...games: Array<[platform: string, title: string]>) {
  return groupGames(games.map(([platform, title], id) => ({ id: id + 1, platform, title }))).map(
    (items: Array<{ id: number }>) => items.map((item) => item.id),
  );
}

it('joins the same game bought in different stores under slightly different names', () => {
  expect(group(['epic', 'Tomb Raider GAME OF THE YEAR EDITION'], ['steam', 'Tomb Raider Game of the Year'])).toEqual([[1, 2]]);
  expect(group(['epic', 'Rise of the Tomb Raider: 20 Year Celebration'], ['steam', 'Rise of the Tomb Raider™'])).toEqual([[1, 2]]);
  expect(group(['epic', 'Jorel’s Brother & Co.'], ['steam', "JOREL'S BROTHER and Co"], ['external', 'Jorels Brother and Co'])).toEqual([[1, 2, 3]]);
});

it('keeps different products apart', () => {
  expect(group(['epic', 'Monument Valley'], ['steam', 'Monument Valley 2'])).toHaveLength(2);
  expect(group(['epic', 'Mafia'], ['steam', 'Mafia: Definitive Edition'])).toHaveLength(2);
  expect(group(['epic', 'Same'], ['epic', 'Same'])).toHaveLength(2);
  expect(group(['epic', '!!!'], ['steam', '???'])).toHaveLength(2);
});

it('falls back to the exact name when a store has more than one edition', () => {
  expect(
    group(['steam', 'Game'], ['steam', 'Game Deluxe Edition'], ['epic', 'Game: Deluxe Edition']),
  ).toEqual([[1], [2, 3]]);
});
