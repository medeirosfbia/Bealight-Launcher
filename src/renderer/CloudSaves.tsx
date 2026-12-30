import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from './errors';
import type { Notify } from './Toasts';
import type { Game } from './types';

export type SavesStatus =
  | { supported: false }
  | {
      supported: true;
      auto: boolean;
      busy: boolean;
      syncedAt: string | null;
      pending: boolean;
      error: string | null;
      hasBackups: boolean;
    };

export interface SavesConflict {
  state: 'conflict';
  local: { id: string; date: string };
  remote: { id: string; date: string };
}

export type SavesResult =
  | SavesConflict
  | { state: 'synced' | 'uploaded' | 'downloaded' | 'empty' | 'not-ready' | 'unsupported' };

// Responde a um conflito, dizendo quais saves a pessoa viu ao escolher.
export interface SavesChoice {
  keep: 'local' | 'cloud';
  local: string;
  remote: string;
}

const results: Record<Exclude<SavesResult['state'], 'conflict'>, string> = {
  synced: 'Os saves já estavam iguais aos da nuvem.',
  uploaded: 'Saves enviados para a nuvem.',
  downloaded: 'Saves da nuvem baixados.',
  empty: 'Ainda não há saves, nem aqui nem na nuvem.',
  'not-ready': 'Abra o jogo uma vez para criar a pasta dos saves.',
  unsupported: 'Este jogo não guarda saves na nuvem da Epic.',
};

export function describeSavesResult(result: SavesResult): string | null {
  return result.state === 'conflict' ? null : results[result.state];
}

function formatMoment(date: string): string {
  return new Date(date).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });
}

function describeStatus(status: Extract<SavesStatus, { supported: true }>): string {
  if (status.busy) {
    return 'Sincronizando…';
  }
  if (status.syncedAt === null) {
    return 'Ainda não sincronizados. Por enquanto, os saves estão só neste computador.';
  }
  const moment = formatMoment(status.syncedAt);
  return status.pending
    ? `Há progresso ainda não enviado. A última sincronização foi em ${moment}.`
    : `Iguais aos da nuvem. Conferido em ${moment}.`;
}

interface Props {
  game: Game;
  connected: boolean;
  disabled: boolean;
  notify: Notify;
  onConflict: (game: Game, conflict: SavesConflict) => void;
}

export function CloudSaves({ game, connected, disabled, notify, onConflict }: Props) {
  const [status, setStatus] = useState<SavesStatus | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      void window.biblioteca
        ?.getEpicSaves(game.id)
        .then((result) => active && setStatus(result))
        .catch((error: unknown) => {
          console.error('Não foi possível consultar os saves.', error);
        });
    };
    load();
    const unsubscribe = window.biblioteca?.onEpicSavesChange((id) => id === game.id && load());
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [game.id, game.installed]);

  if (!status?.supported) {
    return null;
  }

  const fail = (error: unknown, fallback: string) => {
    console.error(fallback, error);
    notify('error', getErrorMessage(error, fallback));
  };

  const sync = async () => {
    try {
      const result = await window.biblioteca!.syncEpicSaves(game.id);
      if (result.state === 'conflict') {
        onConflict(game, result);
      } else {
        notify('success', describeSavesResult(result)!);
      }
    } catch (error) {
      fail(error, 'Não foi possível sincronizar os saves.');
    }
  };

  const setAuto = (auto: boolean) => {
    setStatus({ ...status, auto });
    void window.biblioteca?.setEpicSavesAuto(game.id, auto).catch((error: unknown) => {
      setStatus({ ...status, auto: !auto });
      fail(error, 'Não foi possível mudar a sincronização.');
    });
  };

  return (
    <section className="cloud-saves" aria-labelledby="cloud-saves-title">
      <h3 id="cloud-saves-title">Saves na nuvem</h3>
      <p role="status">{describeStatus(status)}</p>
      {status.error && !status.busy && <p className="cloud-saves-error">{status.error}</p>}
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={status.auto}
          onChange={(event) => setAuto(event.target.checked)}
        />
        Sincronizar ao abrir e ao fechar o jogo
      </label>
      <div className="cloud-saves-actions">
        <button
          type="button"
          className="secondary-button"
          disabled={!connected || disabled || status.busy}
          onClick={() => void sync()}
        >
          Sincronizar agora
        </button>
        {status.hasBackups && (
          <button
            type="button"
            className="link-button"
            onClick={() =>
              void window.biblioteca
                ?.openEpicSaveBackups(game.id)
                .catch((error: unknown) => fail(error, 'Não foi possível abrir as cópias.'))
            }
          >
            Abrir cópias de segurança
          </button>
        )}
      </div>
    </section>
  );
}

interface DialogProps {
  game: Game;
  conflict: SavesConflict;
  // Presente quando o conflito apareceu ao clicar em Jogar.
  onPlayAnyway: (() => void) | null;
  onChoose: (choice: SavesChoice) => void;
  onClose: () => void;
}

export function SavesConflictDialog({ game, conflict, onPlayAnyway, onChoose, onClose }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const { local, remote } = conflict;
  const choose = (keep: SavesChoice['keep']) =>
    onChoose({ keep, local: local.id, remote: remote.id });
  const localIsNewer = Date.parse(local.date) > Date.parse(remote.date);

  return (
    <dialog
      ref={dialog}
      className="install-dialog saves-dialog"
      aria-labelledby="saves-dialog-title"
      onClose={onClose}
    >
      <div>
        <p className="dialog-kind">{game.title}</p>
        <h3 id="saves-dialog-title">Quais saves você quer manter?</h3>
      </div>
      <p>
        Os saves daqui e os da nuvem são diferentes. O que você não escolher fica guardado nas
        cópias de segurança deste computador.
      </p>
      <div className="saves-options">
        <button type="button" onClick={() => choose('local')}>
          <strong>Deste computador</strong>
          <span>{formatMoment(local.date)}</span>
          {localIsNewer && <span className="saves-newer">Mais recente</span>}
        </button>
        <button type="button" onClick={() => choose('cloud')}>
          <strong>Da nuvem</strong>
          <span>{formatMoment(remote.date)}</span>
          {!localIsNewer && <span className="saves-newer">Mais recente</span>}
        </button>
      </div>
      <footer>
        {onPlayAnyway && (
          <button type="button" className="secondary-button" onClick={onPlayAnyway}>
            Jogar sem sincronizar
          </button>
        )}
        <button
          type="button"
          className="secondary-button"
          autoFocus
          onClick={() => dialog.current?.close()}
        >
          Decidir depois
        </button>
      </footer>
    </dialog>
  );
}
