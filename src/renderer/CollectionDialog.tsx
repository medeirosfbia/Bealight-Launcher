import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getErrorMessage } from './errors';
import type { Game, GameCollection, Labels } from './types';

export type CollectionDialogTarget =
  | { kind: 'create' }
  | { kind: 'rename' | 'delete'; collection: GameCollection }
  | { kind: 'game'; game: Game };

interface Props {
  target: CollectionDialogTarget;
  labels: Labels | null;
  onChange: () => void;
  onDeleted: (id: number) => void;
  onClose: () => void;
}

const titles = {
  create: 'Nova coleção',
  rename: 'Renomear coleção',
  delete: 'Excluir coleção',
  game: 'Coleções',
};

export function CollectionDialog({ target, labels, onChange, onDeleted, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(target.kind === 'rename' ? target.collection.name : '');
  const [included, setIncluded] = useState<ReadonlySet<number>>(
    new Set(target.kind === 'game' ? target.game.collections : []),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const save = async (task: () => Promise<void>, closes: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await task();
      onChange();
      if (closes) {
        dialog.current?.close();
      }
    } catch (reason) {
      console.error('Não foi possível alterar a coleção.', reason);
      setError(getErrorMessage(reason, 'Não foi possível alterar a coleção.'));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (game: Game, id: number, include: boolean) =>
    save(async () => {
      await window.biblioteca?.setInCollection(id, game.id, include);
      setIncluded((current) => {
        const next = new Set(current);
        if (include) {
          next.add(id);
        } else {
          next.delete(id);
        }
        return next;
      });
    }, false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (target.kind === 'rename') {
      void save(
        async () => window.biblioteca?.renameCollection(target.collection.id, name),
        true,
      );
    } else if (target.kind === 'delete') {
      void save(async () => {
        await window.biblioteca?.deleteCollection(target.collection.id);
        onDeleted(target.collection.id);
      }, true);
    } else {
      void save(async () => {
        const id = await window.biblioteca?.createCollection(name);
        if (target.kind === 'game' && id !== undefined) {
          await window.biblioteca?.setInCollection(id, target.game.id, true);
          setIncluded((current) => new Set(current).add(id));
          setName('');
        }
      }, target.kind === 'create');
    }
  };

  const nameField = (
    <label className="dialog-field">
      {target.kind === 'game' ? 'Nova coleção' : 'Nome'}
      <input
        type="text"
        value={name}
        maxLength={60}
        autoFocus={target.kind !== 'game'}
        onChange={(event) => setName(event.target.value)}
      />
    </label>
  );

  return (
    <dialog
      ref={dialog}
      className="install-dialog collection-dialog"
      aria-labelledby="collection-dialog-title"
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div>
          {target.kind === 'game' && <p className="dialog-kind">{target.game.title}</p>}
          <h3 id="collection-dialog-title">{titles[target.kind]}</h3>
        </div>

        {target.kind === 'delete' && (
          <p>
            “{target.collection.name}” será excluída. Os jogos continuam na sua biblioteca.
          </p>
        )}
        {(target.kind === 'create' || target.kind === 'rename') && nameField}
        {target.kind === 'game' && (
          <>
            {labels && labels.collections.length > 0 && (
              <ul className="collection-options">
                {labels.collections.map((collection) => (
                  <li key={collection.id}>
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={included.has(collection.id)}
                        disabled={saving}
                        onChange={(event) =>
                          void toggle(target.game, collection.id, event.target.checked)
                        }
                      />
                      <span>{collection.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <div className="new-collection">
              {nameField}
              <button
                type="submit"
                className="secondary-button"
                disabled={saving || name.trim() === ''}
              >
                Criar e adicionar
              </button>
            </div>
          </>
        )}
        {error && <p className="notice error" role="alert">{error}</p>}

        <footer>
          <button
            type="button"
            className="secondary-button"
            autoFocus={target.kind === 'delete'}
            onClick={() => dialog.current?.close()}
          >
            {target.kind === 'game' ? 'Fechar' : 'Cancelar'}
          </button>
          {target.kind !== 'game' && (
            <button
              type="submit"
              className={target.kind === 'delete' ? 'primary-button danger' : 'primary-button'}
              disabled={saving || (target.kind !== 'delete' && name.trim() === '')}
            >
              {target.kind === 'delete' ? 'Excluir' : target.kind === 'create' ? 'Criar' : 'Salvar'}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
