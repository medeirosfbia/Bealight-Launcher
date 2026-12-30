import { Cover } from './Cover';
import { formatSize } from './format';
import type { GameDialog } from './GameDialogs';
import type { OpenMenu } from './GameMenu';
import { Icon } from './icons';
import { LabelSelect } from './LabelSelect';
import { describePlay, type Situation } from './suggestions';
import { describeStores, isSteam, type Game, type Labels, type StorageInfo } from './types';
import type { GameActions } from './useGameActions';
import type { Suggestions } from './useSuggestions';

const situations: Array<{ id: Situation; label: string }> = [
  { id: 'any', label: 'Tanto faz' },
  { id: 'new', label: 'Nunca joguei' },
  { id: 'resume', label: 'Retomar' },
];

interface Props {
  suggestions: Suggestions;
  labels: Labels | null;
  sizes: StorageInfo['sizes'];
  freeSpace: number | null;
  connected: boolean | null;
  actions: GameActions;
  onOpen: (game: Game) => void;
  onSkip: (game: Game) => void;
  onDialog: (dialog: GameDialog) => void;
  onMenu: OpenMenu;
}

export function SuggestionsPage(props: Props) {
  const { suggestions, sizes, freeSpace, connected, actions, onOpen, onDialog, onMenu } = props;
  const { filter, main, shown } = suggestions;

  const describeSpace = (game: Game): string | null => {
    const size = sizes[game.id]?.disk;
    if (game.installed === 1 || size === undefined) {
      return null;
    }
    return freeSpace !== null && size > freeSpace
      ? `Ocupa ${formatSize(size)} e não cabe no disco`
      : `Ocupa ${formatSize(size)}`;
  };

  const renderMainAction = (game: Game) => {
    if (game.installed !== 1) {
      return (
        <button
          type="button"
          className="primary-button"
          disabled={!isSteam(game) && (connected !== true || actions.action !== null)}
          onClick={() =>
            isSteam(game)
              ? void actions.openSteam(game, 'install')
              : onDialog({ kind: 'install', game })
          }
        >
          Instalar
        </button>
      );
    }
    const state = actions.getRunState(game.id);
    const opening = state === 'starting' || actions.target?.id === game.id;
    return (
      <button
        type="button"
        className="primary-button"
        disabled={!actions.canLaunch(game, connected)}
        onClick={() => void actions.launch(game)}
      >
        <Icon name="play" />
        {state === 'running' ? 'Em execução' : opening ? 'Abrindo…' : 'Jogar'}
      </button>
    );
  };

  const hasDescription = main?.description && main.description.length > main.title.length + 20;

  return (
    <>
      <div className="top-bar suggestion-filters">
        <div className="filter-group" role="group" aria-label="O que você procura">
          {situations.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter.situation === id}
              onClick={() => suggestions.changeFilter({ situation: id })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="filter-group" role="group" aria-label="De onde sugerir">
          <button
            type="button"
            aria-pressed={filter.installedOnly}
            onClick={() => suggestions.changeFilter({ installedOnly: true })}
          >
            Instalados
          </button>
          <button
            type="button"
            aria-pressed={!filter.installedOnly}
            onClick={() => suggestions.changeFilter({ installedOnly: false })}
          >
            Biblioteca toda
          </button>
        </div>
        <LabelSelect
          labels={props.labels}
          value={filter}
          onChange={suggestions.changeFilter}
          withHistory={false}
        />
      </div>

      {main && (
        <section
          className="featured suggestion"
          aria-label="Sugestão"
          onContextMenu={(event) => onMenu(main, event)}
        >
          <Cover
            key={main.id}
            className="featured-art"
            url={main.cover_url}
            label=""
            widths={[960, 1280, 1920]}
            sizes="100vw"
          />
          <div className="featured-info" aria-live="polite">
            <p>{describePlay(main)}</p>
            <h2>{main.title}</h2>
            {main.note && (
              <p className="suggestion-note">
                <strong>Onde parei</strong>
                <span>{main.note}</span>
              </p>
            )}
            {!main.note && hasDescription && <p className="suggestion-description">{main.description}</p>}
            <p className="suggestion-facts">
              {[describeStores(main), describeSpace(main)].filter(Boolean).join('. ')}
            </p>
            <div className="featured-actions">
              {renderMainAction(main)}
              {suggestions.hasMore && (
                <button type="button" className="secondary-button" onClick={suggestions.next}>
                  <Icon name="dice" />
                  Sortear outros
                </button>
              )}
              <button type="button" className="secondary-button" onClick={() => onOpen(main)}>
                Ver detalhes
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => props.onSkip(main)}
              >
                Não sugerir mais
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="library-body">
        {suggestions.failed && (
          <p className="notice error" role="alert">Não foi possível carregar as sugestões.</p>
        )}
        {!suggestions.ready && !suggestions.failed && (
          <p className="loading" role="status">Escolhendo…</p>
        )}
        {suggestions.ready && !main && (
          <div className="empty-library">
            <h3>Nada para sugerir</h3>
            <p>
              {filter.installedOnly
                ? 'Nenhum jogo instalado combina com essa escolha. Tente a biblioteca toda.'
                : 'Nenhum jogo combina com essa escolha. Tente outra.'}
            </p>
          </div>
        )}
        {main && shown.length > 1 && (
          <section aria-labelledby="other-suggestions">
            <h3 id="other-suggestions" className="suggestion-title">Ou então</h3>
            <ul className="game-grid">
              {shown
                .filter((game) => game.id !== main.id)
                .map((game) => (
                  <li key={game.id} onContextMenu={(event) => onMenu(game, event)}>
                    <button
                      type="button"
                      className="game-card"
                      onClick={() => {
                        suggestions.choose(game);
                        window.scrollTo(0, 0);
                      }}
                    >
                      <span className="game-cover">
                        <Cover
                          url={game.portrait_url ?? game.cover_url}
                          label={game.title}
                          widths={[200, 300, 400, 600]}
                          sizes="220px"
                        />
                      </span>
                      <span className="game-name">{game.title}</span>
                      <span className="suggestion-reason">{describePlay(game)}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
