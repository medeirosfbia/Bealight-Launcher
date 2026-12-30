import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { updateCatalog } = require('./catalog.js');
const { getStoreCategories } = require('./categories.js');
const {
  createCollection,
  deleteCollection,
  listLabels,
  renameCollection,
  setInCollection,
} = require('./collections.js');
const { listGames, openDatabase } = require('./database.js');

let directory: string;
let database: any;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'bealight-catalog-'));
  database = openDatabase(path.join(directory, 'biblioteca.db'));
});

afterEach(() => {
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

function addGame(platform: string, id: string, title: string, minutes: number | null = null) {
  return Number(
    database
      .prepare(
        `INSERT INTO games (platform, external_id, title, installed, playtime_minutes,
                            created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, '', '')`,
      )
      .run(platform, id, title, minutes).lastInsertRowid,
  );
}

// Responde como a Steam: a busca devolve jogos parecidos, e o 10 é um quebra-cabeça em dupla.
function createFetch(names: Record<string, number> = { Enigma: 10, 'Enigma 2': 11 }) {
  return vi.fn(async (url: URL) => {
    const body = url.pathname.includes('storesearch')
      ? { items: Object.entries(names).map(([name, id]) => ({ name, id })) }
      : {
          response: {
            store_items: JSON.parse(url.searchParams.get('input_json')!).ids.map(
              ({ appid }: { appid: number }) => ({
                appid,
                success: 1,
                tags: [{ tagid: 1664, weight: 900 }, { tagid: 19, weight: 100 }],
                categories: { supported_player_categoryids: [2, 9] },
              }),
            ),
          },
        };
    return { ok: true, status: 200, json: async () => body };
  });
}

it('classifica jogos das duas lojas e não pergunta de novo', async () => {
  addGame('steam', '10', 'Enigma');
  addGame('epic', 'E', 'Enigma: Deluxe Edition');
  addGame('epic', 'X', 'Outra Coisa');
  const fetchImpl = createFetch();

  expect(await updateCatalog(database, { fetchImpl })).toBe(true);
  expect(listGames(database, { category: 'puzzle' })).toHaveLength(1);
  expect(listGames(database, { category: 'puzzle' })[0].copies).toHaveLength(2);
  expect(listGames(database, { category: 'coop' })).toHaveLength(1);
  expect(listGames(database, { category: 'action' })).toEqual([]);
  expect(listGames(database, { category: 'none' })).toMatchObject([{ title: 'Outra Coisa' }]);

  fetchImpl.mockClear();
  expect(await updateCatalog(database, { fetchImpl })).toBe(false);
  expect(fetchImpl).not.toHaveBeenCalled();
});

it('tenta de novo depois de uma falha de conexão', async () => {
  addGame('epic', 'E', 'Enigma');
  const failure = vi.fn(async () => ({ ok: false, status: 429 }));

  await expect(updateCatalog(database, { fetchImpl: failure })).rejects.toThrow('429');
  expect(await updateCatalog(database, { fetchImpl: createFetch() })).toBe(true);
  expect(listGames(database, { category: 'puzzle' })).toHaveLength(1);
});

it('usa etiquetas menos votadas só quando nenhuma forte serve', () => {
  expect(getStoreCategories({ tags: [[4166, 900], [21, 300], [19, 100]] })).toEqual(['adventure']);
  expect(getStoreCategories({ epicTags: ['RACING', 'CO_OP'] })).toEqual(['racing', 'coop']);
  expect(getStoreCategories({})).toEqual([]);
});

it('separa os jogos pelo histórico', () => {
  addGame('steam', '1', 'Fechado', 0);
  addGame('steam', '2', 'Largado', 30);
  addGame('steam', '3', 'Querido', 3000);

  const titles = (category: string) =>
    listGames(database, { category }).map((game: { title: string }) => game.title);
  expect(titles('never-played')).toEqual(['Fechado']);
  expect(titles('dropped')).toEqual(['Largado']);
  expect(titles('most-played')).toEqual(['Querido']);
  expect(() => listGames(database, { category: 'nada' })).toThrow('Categoria inválida');
});

it('guarda coleções para todas as cópias de um jogo', () => {
  const steam = addGame('steam', '10', 'Enigma');
  addGame('epic', 'E', 'Enigma');
  const other = addGame('steam', '20', 'Outro');

  const id = createCollection(database, '  Fim de   semana ');
  setInCollection(database, id, steam, true);
  setInCollection(database, id, other, true);
  expect(listLabels(database).collections).toMatchObject([{ name: 'Fim de semana', count: 2 }]);
  setInCollection(database, id, steam, false);
  expect(listGames(database, { collection: id })).toMatchObject([{ title: 'Outro' }]);

  expect(() => createCollection(database, 'FIM DE SEMANA')).toThrow('Já existe');
  expect(() => createCollection(database, '  ')).toThrow('Dê um nome');
  renameCollection(database, id, 'Fim de Semana');
  expect(() => renameCollection(database, 99, 'Outra')).toThrow('não existe mais');

  deleteCollection(database, id);
  expect(listLabels(database).collections).toEqual([]);
  expect(listGames(database, {})).toHaveLength(2);
});
