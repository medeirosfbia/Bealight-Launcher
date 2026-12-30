const { CATEGORIES } = require('./categories');
const { listGames } = require('./database');

const MAX_NAME = 60;
const COVERS = 3;

function assertCollection(database, id) {
  const found =
    Number.isSafeInteger(id) && database.prepare('SELECT 1 FROM collections WHERE id = ?').get(id);
  if (!found) {
    throw new Error('Esta coleção não existe mais.');
  }
}

function validateName(database, input, ownId = null) {
  const name = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
  if (name === '' || name.length > MAX_NAME) {
    throw new Error(`Dê um nome de até ${MAX_NAME} caracteres para a coleção.`);
  }
  const isSame = (other) => other.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR');
  const repeated = database
    .prepare('SELECT id, name FROM collections')
    .all()
    .some((collection) => collection.id !== ownId && isSame(collection.name));
  if (repeated) {
    throw new Error('Já existe uma coleção com esse nome.');
  }
  return name;
}

function createCollection(database, name) {
  return Number(
    database
      .prepare('INSERT INTO collections (name, created_at) VALUES (?, ?)')
      .run(validateName(database, name), new Date().toISOString()).lastInsertRowid,
  );
}

function renameCollection(database, id, name) {
  assertCollection(database, id);
  database
    .prepare('UPDATE collections SET name = ? WHERE id = ?')
    .run(validateName(database, name, id), id);
}

// Só a coleção é apagada; os jogos continuam na biblioteca.
function deleteCollection(database, id) {
  assertCollection(database, id);
  database.prepare('DELETE FROM collections WHERE id = ?').run(id);
}

function setInCollection(database, id, gameId, included) {
  assertCollection(database, id);
  if (!Number.isSafeInteger(gameId) || typeof included !== 'boolean') {
    throw new TypeError('Jogo inválido.');
  }
  const game = listGames(database, { section: 'games' }).find((item) =>
    item.copies.some((copy) => copy.id === gameId),
  );
  if (!game) {
    throw new Error('Este jogo não está na biblioteca.');
  }
  const change = database.prepare(
    included
      ? 'INSERT OR IGNORE INTO collection_games (collection_id, game_id) VALUES (?, ?)'
      : 'DELETE FROM collection_games WHERE collection_id = ? AND game_id = ?',
  );
  database.transaction(() => {
    for (const copy of game.copies) {
      change.run(id, copy.id);
    }
  })();
}

// Espalhadas pela lista, para as categorias não mostrarem todas os mesmos primeiros jogos.
function pickCovers(games) {
  const covers = games.map((game) => game.portrait_url).filter(Boolean);
  const step = Math.max(1, covers.length / COVERS);
  return covers.filter((_cover, index) => Math.floor(index / step) !== Math.floor((index - 1) / step))
    .slice(0, COVERS);
}

// Coleções da pessoa e categorias automáticas, com quantos jogos há em cada uma.
function listLabels(database) {
  const games = listGames(database, { section: 'games' });
  const summarize = (label, matches) => ({
    ...label,
    count: matches.length,
    covers: pickCovers(matches),
  });
  return {
    collections: database
      .prepare('SELECT id, name FROM collections')
      .all()
      .sort((first, second) => first.name.localeCompare(second.name, 'pt-BR'))
      .map((collection) =>
        summarize(
          collection,
          games.filter((game) => game.collections.includes(collection.id)),
        ),
      ),
    categories: CATEGORIES.map((category) =>
      summarize(
        category,
        games.filter((game) => game.categories.includes(category.id)),
      ),
    ).filter((category) => category.count > 0),
  };
}

module.exports = {
  createCollection,
  deleteCollection,
  listLabels,
  renameCollection,
  setInCollection,
};
