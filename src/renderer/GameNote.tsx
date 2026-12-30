import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from './icons';
import type { Game } from './types';

interface Props {
  game: Game;
  onSave: (game: Game, note: string) => Promise<boolean>;
}

// O que a pessoa escreveu sobre onde parou no jogo.
export function GameNote({ game, onSave }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saved = game.note ?? '';

  // Sair da página com o texto aberto também guarda; só "Cancelar" descarta.
  const pending = useRef<(() => void) | null>(null);
  pending.current =
    draft !== null && !saving && draft.trim() !== saved ? () => void onSave(game, draft) : null;
  useEffect(() => () => pending.current?.(), []);

  const save = async (note: string) => {
    setSaving(true);
    if (await onSave(game, note)) {
      setDraft(null);
    }
    setSaving(false);
  };

  if (draft === null) {
    return saved === '' ? (
      <button
        type="button"
        className="secondary-button game-note-add"
        onClick={() => setDraft('')}
      >
        <Icon name="note" />
        Anotar onde parei
      </button>
    ) : (
      <section className="game-note" aria-labelledby="game-note-title">
        <h3 id="game-note-title">Onde parei</h3>
        <p className="game-note-text">{saved}</p>
        <p className="game-note-date">
          {game.noted_at &&
            `Anotado em ${new Date(game.noted_at).toLocaleDateString('pt-BR', { dateStyle: 'long' })}`}
          <button type="button" className="link-button" onClick={() => setDraft(saved)}>
            Editar
          </button>
          <button
            type="button"
            className="link-button"
            disabled={saving}
            onClick={() => void save('')}
          >
            Apagar
          </button>
        </p>
      </section>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save(draft);
  };

  return (
    <form className="game-note" onSubmit={submit}>
      <label className="dialog-field">
        Onde parei
        <textarea
          value={draft}
          rows={4}
          maxLength={2000}
          autoFocus
          placeholder="Ex.: capítulo 3, falta achar a chave do porão"
          onFocus={({ target }) => target.setSelectionRange(target.value.length, target.value.length)}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && event.ctrlKey && !saving) {
              event.preventDefault();
              void save(draft);
            }
          }}
        />
      </label>
      <div className="game-note-actions">
        <button
          type="submit"
          className="primary-button"
          disabled={saving || (saved === '' && draft.trim() === '')}
        >
          Salvar
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={saving}
          onClick={() => setDraft(null)}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
