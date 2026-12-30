import { NO_LABEL, type Category, type Collection, type LabelFilter, type Labels } from './types';

export const categoryGroups: Array<{ id: Category['group']; name: string }> = [
  { id: 'genre', name: 'Gênero' },
  { id: 'players', name: 'Com quem jogar' },
  { id: 'history', name: 'Seu histórico' },
];

interface Props {
  labels: Labels | null;
  value: LabelFilter;
  onChange: (label: LabelFilter & { section?: Collection }) => void;
  // Na biblioteca, o mesmo seletor também escolhe favoritos, conteúdos adicionais etc.
  section?: Collection;
  sections?: Array<{ id: Collection; name: string }>;
  withHistory?: boolean;
}

export function LabelSelect({
  labels,
  value,
  onChange,
  section = 'games',
  sections = [],
  withHistory = true,
}: Props) {
  if (!labels && sections.length === 0) {
    return null;
  }
  const selected =
    value.collection !== null
      ? `collection:${value.collection}`
      : value.category !== null
        ? `category:${value.category}`
        : section === 'games'
          ? ''
          : `section:${section}`;
  return (
    <select
      className="label-select"
      aria-label="Categoria ou coleção"
      value={selected}
      onChange={(event) => {
        const [kind, id] = event.target.value.split(':');
        onChange({
          ...NO_LABEL,
          ...(sections.length > 0 && {
            section: kind === 'section' ? (id as Collection) : 'games',
          }),
          ...(kind === 'collection' && { collection: Number(id) }),
          ...(kind === 'category' && { category: id }),
        });
      }}
    >
      <option value="">
        {sections.length > 0 ? 'Todos os jogos' : 'Todas as categorias'}
      </option>
      {sections.map(({ id, name }) => (
        <option key={id} value={`section:${id}`}>{name}</option>
      ))}
      {labels && labels.collections.length > 0 && (
        <optgroup label="Minhas coleções">
          {labels.collections.map(({ id, name }) => (
            <option key={id} value={`collection:${id}`}>{name}</option>
          ))}
        </optgroup>
      )}
      {categoryGroups
        .filter(({ id }) => withHistory || id !== 'history')
        .map((group) => (
          <optgroup key={group.id} label={group.name}>
            {labels?.categories
              .filter((category) => category.group === group.id)
              .map(({ id, name }) => (
                <option key={id} value={`category:${id}`}>{name}</option>
              ))}
          </optgroup>
        ))}
    </select>
  );
}
