import { useEffect, useState } from 'react';
import { getErrorMessage } from './errors';
import { formatSize, getSizeFacts } from './format';
import type { Game, GameSize } from './types';

export interface EpicGameDetailsData {
  description: string | null;
  developer: string | null;
  publisher: string | null;
  releaseDate: string | null;
  tags: string[];
  requirements: Array<{
    title: string;
    minimum: string | null;
    recommended: string | null;
  }>;
  version: string | null;
  achievements: number | null;
  cloudSaves: boolean;
  offline: boolean | null;
  freeSpace: number;
}

export interface EpicGameSize {
  downloadSize: number;
  diskSize: number;
}

const tagLabels: Record<string, string> = {
  ACTION: 'Ação',
  ADVENTURE: 'Aventura',
  ARCADE: 'Arcade',
  CARD_GAME: 'Cartas',
  CASUAL: 'Casual',
  CITY_BUILDER: 'Construção de cidades',
  COMEDY: 'Comédia',
  COMPETITIVE: 'Competitivo',
  CO_OP: 'Cooperativo',
  DUNGEON_CRAWLER: 'Exploração de masmorras',
  EARLY_ACCESS: 'Acesso antecipado',
  EXPLORATION: 'Exploração',
  FIGHTING: 'Luta',
  FIRST_PERSON: 'Primeira pessoa',
  FPS: 'FPS',
  HORROR: 'Terror',
  INDIE: 'Indie',
  INVESTIGATION: 'Investigação',
  METROIDVANIA: 'Metroidvania',
  MULTIPLAYER: 'Multijogador',
  NARRATION: 'Narrativa',
  OPEN_WORLD: 'Mundo aberto',
  PARTY: 'Festa',
  PHYSICS: 'Física',
  PLATFORMER: 'Plataforma',
  PUZZLE: 'Quebra-cabeça',
  RACING: 'Corrida',
  ROGUE_LIKE: 'Roguelike',
  ROGUE_LITE: 'Roguelite',
  RPG: 'RPG',
  SHOOTER: 'Tiro',
  SIMULATION: 'Simulação',
  SINGLE_PLAYER: 'Um jogador',
  SPACE_SIM: 'Simulação espacial',
  STEALTH: 'Furtivo',
  STRATEGY: 'Estratégia',
  SUPERNATURAL: 'Sobrenatural',
  TURN_BASED: 'Por turnos',
};

function formatTag(tag: string): string {
  return tagLabels[tag] ?? tag.charAt(0) + tag.slice(1).toLowerCase().replace(/_/g, ' ');
}

interface Props {
  gameId: number;
  connected: boolean;
  installed: boolean;
  installedBy: Game['installed_by'];
  installPath: string | null;
  measured: GameSize | undefined;
  fallbackDescription: string | null;
}

const CLOUD_SAVES_HINTS: Record<string, string> = {
  heroic: 'Sim. Confira no Heroic se a sincronização está ligada',
  epic: 'Sim. O programa da Epic cuida da sincronização',
};

// Montado com key={gameId}: o estado pertence a um único jogo.
export function EpicGameDetails({
  gameId,
  connected,
  installed,
  installedBy,
  installPath,
  measured,
  fallbackDescription,
}: Props) {
  const [details, setDetails] = useState<EpicGameDetailsData | null>(null);
  const [detailsFailed, setDetailsFailed] = useState(false);
  const [size, setSize] = useState<EpicGameSize | null>(null);
  const [sizeState, setSizeState] = useState<'loading' | 'done' | 'failed'>('loading');
  const [sizeError, setSizeError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void window.biblioteca
      ?.getEpicGameDetails(gameId)
      .then((result) => active && setDetails(result))
      .catch((error: unknown) => {
        console.error('Não foi possível carregar os detalhes do jogo.', error);
        if (active) {
          setDetailsFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [gameId]);

  useEffect(() => {
    if (!connected) {
      return;
    }
    let active = true;
    setSizeState('loading');
    // A consulta usa o Legendary; a espera evita iniciá-la ao só passar pelo jogo.
    const timer = window.setTimeout(() => {
      void window.biblioteca
        ?.getEpicGameSize(gameId)
        .then((result) => {
          if (active) {
            setSize(result);
            setSizeState('done');
          }
        })
        .catch((error: unknown) => {
          console.error('Não foi possível consultar o tamanho do jogo.', error);
          if (active) {
            setSizeError(getErrorMessage(error, 'Não foi possível consultar o tamanho.'));
            setSizeState('failed');
          }
        });
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [gameId, connected, attempt]);

  const sizeText = (bytes: number | undefined) => {
    if (bytes !== undefined) {
      return formatSize(bytes);
    }
    return connected && sizeState === 'loading' ? 'Calculando…' : 'Não informado';
  };

  const facts: Array<[string, string | null | undefined]> = [
    ...(installed && measured?.installed !== undefined
      ? getSizeFacts(true, measured, null)
      : ([
          ['Download', sizeText(size?.downloadSize ?? measured?.download)],
          ['Espaço necessário', sizeText(size?.diskSize ?? measured?.disk)],
          ['Livre no disco', details && formatSize(details.freeSpace)],
        ] satisfies Array<[string, string | null]>)),
    ['Lançamento', details?.releaseDate &&
      new Date(details.releaseDate).toLocaleDateString('pt-BR', { dateStyle: 'long' })],
    ['Desenvolvedor', details?.developer],
    ['Distribuidora', details?.publisher],
    ['Gêneros', details?.tags.map(formatTag).join(', ')],
    ['Conquistas', details?.achievements?.toLocaleString('pt-BR')],
    ['Salvamento na nuvem', details && (details.cloudSaves
      ? CLOUD_SAVES_HINTS[installedBy ?? ''] ?? 'Sim'
      : 'Não informado')],
    ['Jogar offline', details && details.offline !== null
      ? details.offline ? 'Sim' : 'Não'
      : null],
    ['Versão', details?.version],
    ['Instalado em', installPath],
  ];
  const lowSpace = !installed && size && details && size.diskSize > details.freeSpace;
  const description = details?.description ?? (detailsFailed ? fallbackDescription : null);

  return (
    <div className="game-extra">
      <div className="game-about">
        <section>
          <h3>Sobre o jogo</h3>
          <p className="game-description">
            {description ??
              (details || detailsFailed
                ? 'A Epic não forneceu uma descrição para este jogo.'
                : 'Carregando…')}
          </p>
        </section>
        {details && details.requirements.length > 0 && (
          <section>
            <h3>Requisitos no Windows</h3>
            <table className="requirements">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Mínimo</th>
                  <th scope="col">Recomendado</th>
                </tr>
              </thead>
              <tbody>
                {details.requirements.map((item, index) => (
                  <tr key={index}>
                    <th scope="row">{item.title}</th>
                    <td>{item.minimum ?? '—'}</td>
                    <td>{item.recommended ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
      <aside className="game-sheet" aria-label="Ficha do jogo">
        {lowSpace && (
          <p className="notice warning" role="status">
            O espaço livre pode não ser suficiente para instalar este jogo.
          </p>
        )}
        <dl className="game-facts">
          {facts.map(([label, value]) => value && (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {connected && sizeState === 'failed' && (
          <p className="size-error">
            {sizeError}{' '}
            <button
              type="button"
              className="link-button"
              onClick={() => setAttempt((current) => current + 1)}
            >
              Tentar de novo
            </button>
          </p>
        )}
      </aside>
    </div>
  );
}
