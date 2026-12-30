import { afterEach, beforeEach, expect, it } from 'vitest';

const { openDatabase } = require('./database.js');
const { findOwnedCopies } = require('./store-ownership.js');

let database: any;

function addGame(platform: string, externalId: string, title: string, access = 'owned') {
  const { lastInsertRowid } = database
    .prepare(
      `INSERT INTO games (platform, external_id, title, created_at, updated_at)
       VALUES (?, ?, ?, '', '')`,
    )
    .run(platform, externalId, title);
  database
    .prepare(
      `INSERT INTO access_records (game_id, access_type, confidence, source)
       VALUES (?, ?, 'confirmed', 'test')`,
    )
    .run(lastInsertRowid, access);
}

const steam = (path: string, title: string) =>
  findOwnedCopies(database, 'steam', `https://store.steampowered.com/${path}`, title);
const epic = (path: string, title: string) =>
  findOwnedCopies(database, 'epic', `https://store.epicgames.com/${path}`, title);

beforeEach(() => {
  database = openDatabase(':memory:');
  addGame('epic', 'a', 'Rise of the Tomb Raider: 20 Year Celebration');
  addGame('steam', '367520', 'Hollow Knight', 'family_shared');
  addGame('steam', '10', 'Ori');
  addGame('steam', '11', 'Ori: Deluxe Edition');
  addGame('external', 'x', 'Elden Ring');
});
afterEach(() => database.close());

it('finds a copy owned in the other store, on sale or not', () => {
  const copy = {
    id: 1,
    platform: 'epic',
    title: 'Rise of the Tomb Raider: 20 Year Celebration',
    sameTitle: false,
    family: false,
  };
  const path = 'app/391220/Rise_of_the_Tomb_Raider/';
  expect(steam(path, 'Economize 90% em Rise of the Tomb Raider™ no Steam')).toEqual([copy]);
  expect(steam(path, 'Rise of the Tomb Raider™ on Steam')).toEqual([copy]);
  expect(steam(path, 'https://store.steampowered.com')).toEqual([copy]);
  expect(epic('p/hollow-knight?lang=pt-BR', 'Hollow Knight | Epic Games Store')).toMatchObject([
    { platform: 'steam', family: true, sameTitle: true },
  ]);
  expect(epic('pt-BR/p/ori', 'Ori | Epic Games Store')).toHaveLength(2);
});

it('tells products of the same store apart', () => {
  expect(steam('app/10/Ori/', 'Ori no Steam')).toMatchObject([{ id: 3 }]);
  expect(epic('p/rise', 'Rise of the Tomb Raider | Epic Games Store')).toEqual([]);
});

it('stays quiet outside product pages and for other products', () => {
  expect(steam('', 'Hollow Knight no Steam')).toEqual([]);
  expect(steam('app/598190/X/', 'Hollow Knight - Official Soundtrack no Steam')).toEqual([]);
  expect(steam('app/1245620/ELDEN_RING/', 'ELDEN RING no Steam')).toEqual([]);
  expect(epic('browse?q=ori', 'Ori | Epic Games Store')).toEqual([]);
  expect(epic('p/ori', 'Um momento…')).toEqual([]);
  expect(
    findOwnedCopies(database, 'steam', 'https://evil.test/app/10/Ori/', 'Ori no Steam'),
  ).toEqual([]);
});
