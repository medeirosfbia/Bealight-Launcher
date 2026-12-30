import { useEffect, useState } from 'react';
import { drawSuggestions, type SuggestionFilter } from './suggestions';
import { NO_LABEL, type Game } from './types';

export const SUGGESTIONS_SHOWN = 4;

export type Suggestions = ReturnType<typeof useSuggestions>;

// Fica fora da página para a sugestão continuar lá quando a pessoa volta da ficha do jogo.
export function useSuggestions(active: boolean, refresh: number) {
  const [filter, setFilter] = useState<SuggestionFilter>({
    situation: 'any',
    installedOnly: true,
    ...NO_LABEL,
  });
  const [games, setGames] = useState<Game[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [order, setOrder] = useState<number[] | null>(null);
  const [start, setStart] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);

  const draw = (list: Game[], next: SuggestionFilter) => {
    setOrder(drawSuggestions(list, next).map((game) => game.id));
    setStart(0);
    setChosen(null);
  };

  useEffect(() => {
    if (!active) {
      return;
    }
    let current = true;
    void window.biblioteca
      ?.listGames({ section: 'games' })
      .then((list) => {
        if (current) {
          setGames(list);
          setFailed(false);
          if (order === null) {
            draw(list, filter);
          }
        }
      })
      .catch((error: unknown) => {
        console.error('Não foi possível carregar as sugestões.', error);
        if (current) {
          setFailed(true);
        }
      });
    return () => {
      current = false;
    };
  }, [active, refresh]);

  // Depois do sorteio, um jogo só sai da lista se a pessoa pedir ou se ele não existir mais.
  // Assim, abrir um "nunca jogado" não troca a sugestão que está na tela.
  const list = (order ?? []).flatMap((id) => {
    const game = games?.find((item) => item.copies.some((copy) => copy.id === id));
    return game && game.skip_suggestion !== 1 ? [game] : [];
  });
  const from = start < list.length ? start : 0;
  const shown = list.slice(from, from + SUGGESTIONS_SHOWN);

  return {
    filter,
    failed,
    ready: order !== null,
    hasMore: list.length > SUGGESTIONS_SHOWN,
    main: shown.find((game) => game.id === chosen) ?? shown[0] ?? null,
    shown,
    choose: (game: Game) => setChosen(game.id),
    changeFilter: (change: Partial<SuggestionFilter>) => {
      const next = { ...filter, ...change };
      setFilter(next);
      if (games) {
        draw(games, next);
      }
    },
    next: () => {
      setChosen(null);
      if (from + SUGGESTIONS_SHOWN < list.length) {
        setStart(from + SUGGESTIONS_SHOWN);
      } else if (games) {
        draw(games, filter);
      }
    },
  };
}
