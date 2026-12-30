import { getSizeFacts } from './format';
import type { Game, GameSize } from './types';

function formatPlaytime(minutes: number | null): string | null {
  if (minutes === null) {
    return null;
  }
  if (minutes === 0) {
    return 'Nunca jogado';
  }
  return minutes < 60
    ? `${minutes} min`
    : `${(minutes / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
}

function describeAccess(types: string | null): string {
  if (types?.includes('family_shared')) {
    return 'Família Steam';
  }
  return types?.includes('free_to_play') ? 'Gratuito' : 'Comprado ou resgatado';
}

interface Props {
  game: Game;
  size: GameSize | undefined;
  freeSpace: number | null;
}

export function SteamGameDetails({ game, size, freeSpace }: Props) {
  const facts: Array<[string, string | null | undefined]> = [
    ...getSizeFacts(game.installed === 1, size, freeSpace),
    ['Tempo de jogo', formatPlaytime(game.playtime_minutes)],
    [
      'Jogado pela última vez',
      game.last_played_at &&
        new Date(game.last_played_at).toLocaleDateString('pt-BR', { dateStyle: 'long' }),
    ],
    ['Desenvolvedor', game.developer],
    ['Acesso', describeAccess(game.access_types)],
    ['Instalado em', game.install_path],
  ];
  return (
    <div className="game-extra">
      <section>
        <h3 className="game-section-title">Sobre o jogo</h3>
        <p className="game-description">
          {game.description ?? 'A Steam não forneceu uma descrição para este jogo.'}
        </p>
      </section>
      <aside className="game-sheet" aria-label="Ficha do jogo">
        <dl className="game-facts">
          {facts.map(([label, value]) => value && (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </aside>
    </div>
  );
}
