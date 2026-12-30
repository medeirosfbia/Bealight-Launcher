const DAY_MS = 24 * 60 * 60 * 1000;

// Categorias de gênero e as etiquetas da comunidade da Steam que levam a cada uma.
const GENRES = [
  { id: 'action', name: 'Ação', tags: [19, 4106, 1646], epic: ['ACTION'] },
  { id: 'adventure', name: 'Aventura', tags: [21, 4106], epic: ['ADVENTURE'] },
  { id: 'story', name: 'Boa história', tags: [1742, 3854, 7702, 5900, 11014, 3799], epic: ['NARRATION'] },
  { id: 'cards', name: 'Cartas e tabuleiro', tags: [1666, 32322, 791774, 17389, 1770, 9271], epic: ['CARD_GAME'] },
  { id: 'management', name: 'Construção e gestão', tags: [12472, 4328, 7332, 1643, 255534, 220585, 91114], epic: ['CITY_BUILDER'] },
  { id: 'racing', name: 'Corrida', tags: [699, 1100687], epic: ['RACING'] },
  { id: 'sports', name: 'Esportes', tags: [701], epic: [] },
  { id: 'strategy', name: 'Estratégia', tags: [9, 1741, 14139, 1676, 1645, 3813, 4364, 1670], epic: ['STRATEGY', 'TURN_BASED'] },
  { id: 'stealth', name: 'Furtivo', tags: [1687], epic: ['STEALTH'] },
  { id: 'fighting', name: 'Luta', tags: [1743, 4736, 6506, 4158], epic: ['FIGHTING'] },
  { id: 'metroidvania', name: 'Metroidvania', tags: [1628], epic: ['METROIDVANIA'] },
  { id: 'mystery', name: 'Mistério', tags: [5716, 8369, 5613], epic: ['INVESTIGATION'] },
  { id: 'open-world', name: 'Mundo aberto', tags: [1695, 1100689], epic: ['OPEN_WORLD'] },
  { id: 'platformer', name: 'Plataforma', tags: [1625, 5379, 3877, 5395, 5537], epic: ['PLATFORMER'] },
  { id: 'puzzle', name: 'Quebra-cabeça', tags: [1664, 5537, 6129, 1730, 1665, 769306], epic: ['PUZZLE'] },
  { id: 'cozy', name: 'Relaxante', tags: [1654, 97376, 552282], epic: [] },
  { id: 'rhythm', name: 'Ritmo', tags: [1752, 1621], epic: [] },
  { id: 'roguelike', name: 'Roguelike', tags: [1716, 3959, 42804, 1091588, 454187], epic: ['ROGUE_LIKE', 'ROGUE_LITE'] },
  { id: 'rpg', name: 'RPG', tags: [122, 4231, 4434, 17305, 10695, 4474, 21725], epic: ['RPG'] },
  { id: 'simulation', name: 'Simulação', tags: [599, 10235, 87918], epic: ['SIMULATION'] },
  { id: 'survival', name: 'Sobrevivência', tags: [1662, 1100689, 3978], epic: [] },
  { id: 'horror', name: 'Terror', tags: [1667, 3978, 1721], epic: ['HORROR'] },
  { id: 'shooter', name: 'Tiro', tags: [1774, 1663, 3814, 353880, 5547], epic: ['SHOOTER', 'FPS'] },
];

// Modos de jogo que o próprio estúdio informa à Steam.
const PLAYERS = [
  { id: 'coop', name: 'Cooperativo', modes: [9, 38, 39, 48], epic: ['CO_OP'] },
  { id: 'local', name: 'No mesmo sofá', modes: [24, 37, 39], epic: [] },
  { id: 'multiplayer', name: 'Multijogador', modes: [1, 20, 27, 36, 37, 47, 49], epic: ['MULTIPLAYER', 'COMPETITIVE'] },
];

const HISTORY = [
  { id: 'never-played', name: 'Nunca joguei' },
  { id: 'dropped', name: 'Comecei e parei' },
  { id: 'most-played', name: 'Mais jogados' },
];

const UNCATEGORIZED = { id: 'none', name: 'Sem gênero' };
const DROPPED_MINUTES = 120;
const DROPPED_DAYS = 30;
const MOST_PLAYED_MINUTES = 20 * 60;

const CATEGORIES = [
  ...GENRES.map(({ id, name }) => ({ id, name, group: 'genre' })),
  { ...UNCATEGORIZED, group: 'genre' },
  ...PLAYERS.map(({ id, name }) => ({ id, name, group: 'players' })),
  ...HISTORY.map((category) => ({ ...category, group: 'history' })),
];

// As etiquetas são votos. As que têm menos da metade dos votos da primeira dizem pouco sobre
// o jogo: quase tudo tem algum voto em "Ação". O corte só baixa se nada passar por ele.
const CUTS = [0.5, 0.25, 0];

function getStoreCategories({ tags = [], players = [], epicTags = [] }) {
  const strongest = Math.max(0, ...tags.map(([, weight]) => weight));
  const findGenres = (cut) => {
    const relevant = tags.filter(([, weight]) => weight >= strongest * cut).map(([tag]) => tag);
    return GENRES.filter((genre) => genre.tags.some((tag) => relevant.includes(tag)));
  };
  // Sem nada da Steam, valem as etiquetas que a página da Epic trouxe.
  const hasEpicTag = ({ epic }) => epic.some((tag) => epicTags.includes(tag));
  const found =
    tags.length > 0
      ? [
          ...(CUTS.map(findGenres).find((genres) => genres.length > 0) ?? []),
          ...PLAYERS.filter((item) => item.modes.some((mode) => players.includes(mode))),
        ]
      : [...GENRES, ...PLAYERS].filter(hasEpicTag);
  return found.map(({ id }) => id);
}

function getHistoryCategories(copies, now) {
  const minutes = copies.reduce((total, copy) => total + (copy.playtime_minutes ?? 0), 0);
  const lastPlayedAt = copies
    .flatMap((copy) => [copy.last_played_at, copy.last_launched_at])
    .filter(Boolean)
    .sort()
    .at(-1);
  if (minutes === 0 && !lastPlayedAt) {
    // Quem anotou onde parou já jogou, mesmo que a loja não informe.
    return copies.some((copy) => copy.note) ? [] : ['never-played'];
  }
  if (minutes >= MOST_PLAYED_MINUTES) {
    return ['most-played'];
  }
  const stopped = !lastPlayedAt || now - Date.parse(lastPlayedAt) > DROPPED_DAYS * DAY_MS;
  return minutes < DROPPED_MINUTES && stopped ? ['dropped'] : [];
}

// Acrescenta a cada jogo as categorias e as coleções dele, somando as das cópias.
function addLabels(database, games, now = Date.now()) {
  const parse = (json) => (json ? JSON.parse(json) : undefined);
  const stored = new Map(
    database
      .prepare(
        `SELECT g.id, c.tags_json, c.players_json, d.store_json
         FROM games g
         LEFT JOIN game_catalog c ON c.game_id = g.id
         LEFT JOIN epic_game_details d ON d.game_id = g.id
         WHERE c.game_id IS NOT NULL OR d.store_json IS NOT NULL`,
      )
      .all()
      .map((row) => [
        row.id,
        getStoreCategories({
          tags: parse(row.tags_json),
          players: parse(row.players_json),
          epicTags: parse(row.store_json)?.tags,
        }),
      ]),
  );
  const collections = new Map();
  for (const row of database.prepare('SELECT collection_id, game_id FROM collection_games').all()) {
    collections.set(row.game_id, [...(collections.get(row.game_id) ?? []), row.collection_id]);
  }
  const isGenre = (id) => GENRES.some((genre) => genre.id === id);
  return games.map((game) => {
    const collect = (labels) => [
      ...new Set(game.copies.flatMap((copy) => labels.get(copy.id) ?? [])),
    ];
    const store = collect(stored);
    const labels = {
      categories: game.is_dlc
        ? []
        : [
            ...store,
            ...(store.some(isGenre) ? [] : [UNCATEGORIZED.id]),
            ...getHistoryCategories(game.copies, now),
          ],
      collections: collect(collections),
    };
    return {
      ...game,
      ...labels,
      copies: game.copies.map((copy) => ({ ...copy, ...labels })),
    };
  });
}

module.exports = { CATEGORIES, addLabels, getStoreCategories };
