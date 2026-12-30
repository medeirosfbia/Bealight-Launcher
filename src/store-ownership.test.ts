import { afterEach, beforeEach, expect, it } from 'vitest';

const { openDatabase } = require('./database.js');
const { findOwnership } = require('./store-ownership.js');
const { getPageReader, parseItems } = require('./store-readers.js');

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

const find = (store: string, url: string, title: string) =>
  findOwnership(database, store, { url, title, list: null })?.games[0] ?? [];
const steam = (path: string, title: string) =>
  find('steam', `https://store.steampowered.com/${path}`, title);
const epic = (path: string, title: string) =>
  find('epic', `https://store.epicgames.com/${path}`, title);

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
  expect(find('steam', 'https://evil.test/app/10/Ori/', 'Ori no Steam')).toEqual([]);
});

it('lists what is already owned in a bundle or cart', () => {
  addGame('epic', 'b', 'Cats & Dogs');
  const items = parseItems([
    { appId: '391220', slug: 'Rise_of_the_Tomb_Raider' },
    { appId: '999', slug: 'Cats__Dogs' },
    { appId: '10', slug: 'Ori' },
    { appId: '1', slug: 'Something_New' },
  ]);
  const page = { url: 'https://store.steampowered.com/cart', title: '' };
  const { kind, total, games } = findOwnership(database, 'steam', {
    ...page,
    list: { kind: 'cart', items },
  });
  expect({ kind, total }).toEqual({ kind: 'cart', total: 4 });
  expect(games.map(([copy]: any) => copy.title)).toEqual([
    'Rise of the Tomb Raider: 20 Year Celebration',
    'Cats & Dogs',
    'Ori',
  ]);
  expect(
    findOwnership(database, 'steam', { ...page, list: { kind: 'cart', items: [] } }),
  ).toBeNull();
});

it('reads only bundles and carts, and accepts only the expected shape', () => {
  const kindOf = (store: string, url: string) => getPageReader(store, url)?.kind;
  expect(kindOf('steam', 'https://store.steampowered.com/cart?l=brazilian')).toBe('cart');
  expect(kindOf('steam', 'https://store.steampowered.com/bundle/34203/X/')).toBe('bundle');
  expect(kindOf('epic', 'https://store.epicgames.com/pt-BR/p/metro-saga-bundle')).toBe('bundle');
  expect(kindOf('steam', 'https://checkout.steampowered.com/cart')).toBeUndefined();
  expect(kindOf('steam', 'https://store.steampowered.com/account/')).toBeUndefined();
  expect(kindOf('epic', 'https://www.epicgames.com/id/login')).toBeUndefined();

  expect(parseItems('x')).toEqual([]);
  expect(parseItems([null, 5, { appId: '1 OR 1' }, { title: { a: 1 } }])).toEqual([]);
  expect(parseItems([{ title: 'A' }, { title: 'A' }])).toEqual([{ appId: null, title: 'A' }]);
});
