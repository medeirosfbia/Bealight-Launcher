// Edições que são o mesmo jogo com extras. "Definitive", "Enhanced", "Remastered" e "Redux"
// ficam de fora porque costumam ser outro produto, vendido à parte.
const EDITION =
  / (?:(?:game of the year|goty)(?: edition)?|(?:digital )?(?:complete|deluxe|gold|premium|standard|ultimate) edition|\d+ year celebration)$/;

function normalizeTitle(title) {
  return title
    .replace(/[™®©'’]/g, '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function getBaseTitle(normalizedTitle) {
  return normalizedTitle.replace(EDITION, '');
}

function groupBy(games, getKey) {
  const groups = new Map();
  for (const game of games) {
    const key = getKey(game);
    groups.set(key, [...(groups.get(key) ?? []), game]);
  }
  return [...groups.values()];
}

// Dois itens da mesma loja são produtos diferentes, por mais parecidos que sejam os nomes.
function hasOnePerStore(games) {
  return new Set(games.map((game) => game.platform)).size === games.length;
}

// Junta as cópias de um mesmo jogo compradas em lojas diferentes. Na dúvida, não junta.
function groupGames(games) {
  const titled = games.map((game) => ({ game, title: normalizeTitle(game.title) }));
  const split = (items, getKey, next) =>
    groupBy(items, getKey).flatMap((group) =>
      hasOnePerStore(group.map((item) => item.game)) ? [group] : next(group),
    );
  return split(
    titled,
    ({ game, title }) => getBaseTitle(title) || game.id,
    (similar) =>
      split(
        similar,
        ({ title }) => title,
        (equal) => equal.map((item) => [item]),
      ),
  ).map((group) => group.map((item) => item.game));
}

module.exports = { getBaseTitle, groupGames, normalizeTitle };
