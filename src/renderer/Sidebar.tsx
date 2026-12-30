import { Icon, Logo } from './icons';
import { storeNames, type Page, type StoreId } from './types';
import type { GameActions } from './useGameActions';

interface Props {
  page: Page;
  actions: GameActions;
  onNavigate: (page: Page) => void;
}

interface ItemProps {
  icon?: 'library' | 'account' | 'settings';
  label: string;
  active: boolean;
  onClick: () => void;
}

function Item({ icon, label, active, onClick }: ItemProps) {
  return (
    <button
      type="button"
      className="nav-item"
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
    >
      {icon && <Icon name={icon} />}
      <span>{label}</span>
    </button>
  );
}

export function Sidebar({ page, actions, onNavigate }: Props) {
  const { action, target, progress, runs } = actions;
  const playing = Object.values(runs).filter(
    (run) => run.state === 'starting' || run.state === 'running',
  );
  return (
    <aside className="sidebar">
      <h1 className="brand">
        <Logo />
        <span>
          One<em>Shelf</em>
        </span>
      </h1>
      <nav aria-label="Principal">
        <Item
          icon="library"
          label="Biblioteca"
          active={page.name === 'library' || page.name === 'game'}
          onClick={() => onNavigate({ name: 'library' })}
        />
        <div className="nav-group" role="group" aria-labelledby="nav-stores">
          <p id="nav-stores">
            <Icon name="store" />
            <span>Lojas</span>
          </p>
          {(Object.keys(storeNames) as StoreId[]).map((store) => (
            <Item
              key={store}
              label={storeNames[store]}
              active={page.name === 'store' && page.store === store}
              onClick={() => onNavigate({ name: 'store', store })}
            />
          ))}
        </div>
        <hr />
        <Item
          icon="account"
          label="Contas"
          active={page.name === 'accounts'}
          onClick={() => onNavigate({ name: 'accounts' })}
        />
        <Item
          icon="settings"
          label="Configurações"
          active={page.name === 'settings'}
          onClick={() => onNavigate({ name: 'settings' })}
        />
      </nav>
      <div className="activity" role="status">
        {action === 'install' && target && (
          <div>
            <strong>{target.title}</strong>
            <span>
              {progress === null ? 'Preparando…' : `Instalando, ${Math.round(progress)}%`}
            </span>
            <progress max={100} value={progress ?? undefined} aria-label="Progresso da instalação" />
          </div>
        )}
        {playing.map((run) => (
          <div key={run.gameId}>
            <strong>{run.title}</strong>
            <span>{run.state === 'starting' ? 'Abrindo…' : 'Jogando agora'}</span>
          </div>
        ))}
      </div>
    </aside>
  );
}
