import { Cover } from './Cover';
import { categoryGroups } from './LabelSelect';
import type { LabelFilter, Labels } from './types';

interface Props {
  labels: Labels | null;
  onOpen: (label: Partial<LabelFilter>) => void;
  onCreate: () => void;
}

interface CardProps {
  name: string;
  count: number;
  covers: string[];
  onClick: () => void;
}

function LabelCard({ name, count, covers, onClick }: CardProps) {
  return (
    <li>
      <button type="button" className="label-card" onClick={onClick}>
        <span className="label-covers" aria-hidden="true">
          {covers.map((url) => (
            <Cover key={url} url={url} label="" widths={[120, 240]} sizes="90px" />
          ))}
        </span>
        <strong>{name}</strong>
        <span className="label-count">{count === 1 ? '1 jogo' : `${count} jogos`}</span>
      </button>
    </li>
  );
}

export function CollectionsPage({ labels, onOpen, onCreate }: Props) {
  return (
    <>
      <header className="page-header collections-header">
        <h2>Coleções</h2>
        <button type="button" className="primary-button" disabled={!labels} onClick={onCreate}>
          Nova coleção
        </button>
      </header>
      {!labels && <p className="loading" role="status">Carregando…</p>}
      {labels?.updating && (
        <p className="notice" role="status">
          Classificando seus jogos. As categorias se completam em instantes.
        </p>
      )}
      {labels && (
        <section className="label-group" aria-labelledby="own-collections">
          <h3 id="own-collections">Minhas coleções</h3>
          {labels.collections.length > 0 ? (
            <ul className="label-grid">
              {labels.collections.map((collection) => (
                <LabelCard
                  key={collection.id}
                  {...collection}
                  onClick={() => onOpen({ collection: collection.id })}
                />
              ))}
            </ul>
          ) : (
            <p className="label-empty">
              Junte jogos do seu jeito, como “Para jogar com amigos” ou “Fim de semana”.
            </p>
          )}
        </section>
      )}
      {categoryGroups.map((group) => {
        const categories = labels?.categories.filter((item) => item.group === group.id) ?? [];
        return (
          categories.length > 0 && (
            <section key={group.id} className="label-group" aria-labelledby={`label-${group.id}`}>
              <h3 id={`label-${group.id}`}>{group.name}</h3>
              <ul className="label-grid">
                {categories.map((category) => (
                  <LabelCard
                    key={category.id}
                    {...category}
                    onClick={() => onOpen({ category: category.id })}
                  />
                ))}
              </ul>
            </section>
          )
        );
      })}
    </>
  );
}
