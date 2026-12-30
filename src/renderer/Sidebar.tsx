import { formatSize } from './format';
import { Icon, Logo } from './icons';
import { StorageMeter } from './StorageMeter';
import { storeNames, type Disk, type Page, type StoreId } from './types';
import type { GameActions } from './useGameActions';

interface Props {
  page: Page;
  actions: GameActions;
  disk: Disk | null;
  onNavigate: (page: Page) => void;
}

interface ItemProps {
  icon?: 'library' | 'dice' | 'collections' | 'account' | 'settings';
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

export function Sidebar({ page, actions, disk, onNavigate }: Props) {
  const { action, target, progress, runs } = actions;
  const playing = Object.values(runs).filter(
    (run) => run.state === 'starting' || run.state === 'running',
  );
  return (
    <aside className="sidebar">
      <h1 className="brand">
        <Logo />
        <span>bealight</span>
      </h1>
      <nav aria-label="Principal">
        <Item
          icon="library"
          label="Biblioteca"
          active={page.name === 'library' || page.name === 'game'}
          onClick={() => onNavigate({ name: 'library' })}
        />
        <Item
          icon="dice"
          label="O que jogar"
          active={page.name === 'suggestions'}
          onClick={() => onNavigate({ name: 'suggestions' })}
        />
        <Item
          icon="collections"
          label="Coleções"
          active={page.name === 'collections'}
          onClick={() => onNavigate({ name: 'collections' })}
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
      {disk && (
        <button
          type="button"
          className="storage-button"
          aria-current={page.name === 'storage' ? 'page' : undefined}
          onClick={() => onNavigate({ name: 'storage' })}
        >
          <span className="storage-title">
            <Icon name="storage" />
            Armazenamento
          </span>
          <StorageMeter disk={disk} />
          <span className="storage-free">
            {formatSize(disk.free)} livres de {formatSize(disk.total)}
          </span>
        </button>
      )}
    </aside>
  );
}
