import type { Game } from './types';

function formatPlaytime(minutes: number | null): string {
  if (!minutes) {
    return 'Nunca jogado';
  }
  return minutes < 60
    ? `${minutes} min`
    : `${(minutes / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
}

export function SteamGameDetails({ game }: { game: Game }) {
  const facts: Array<[string, string | null | undefined]> = [
    ['Tempo de jogo', formatPlaytime(game.playtime_minutes)],
    [
      'Jogado pela última vez',
      game.last_played_at &&
        new Date(game.last_played_at).toLocaleDateString('pt-BR', { dateStyle: 'long' }),
    ],
    ['Desenvolvedor', game.developer],
    ['Acesso', game.access_types?.includes('free_to_play') ? 'Gratuito' : 'Comprado ou resgatado'],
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
