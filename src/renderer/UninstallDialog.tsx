import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from './errors';

export interface UninstallOptions {
  winePrefix: string | null;
  prefixState: 'removable' | 'shared' | 'missing';
  // O progresso mais novo ainda não está na nuvem.
  savesOnlyHere: boolean;
}

export interface UninstallChoice {
  removePrefix: boolean;
  removeSettings: boolean;
}

interface Props {
  game: { id: number; title: string; install_path: string | null };
  onClose: () => void;
  onUninstall: (choice: UninstallChoice) => void;
}

export function UninstallDialog({ game, onClose, onUninstall }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<UninstallOptions | null>(null);
  const [removePrefix, setRemovePrefix] = useState(false);
  const [removeSettings, setRemoveSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    void window.biblioteca
      ?.getEpicUninstallOptions(game.id)
      .then((result) => active && setOptions(result))
      .catch((reason: unknown) => {
        console.error('Não foi possível carregar as opções de desinstalação.', reason);
        if (active) {
          setError(getErrorMessage(reason, 'Não foi possível carregar as opções.'));
        }
      });
    return () => {
      active = false;
    };
  }, [game.id]);

  return (
    <dialog
      ref={dialog}
      className="install-dialog"
      aria-labelledby="uninstall-dialog-title"
      onClose={onClose}
    >
      <div>
        <p className="dialog-kind">Desinstalar</p>
        <h3 id="uninstall-dialog-title">
          Tem certeza de que deseja desinstalar “{game.title}”?
        </h3>
      </div>
      {game.install_path && (
        <p className="disk-space">Os arquivos do jogo serão apagados de {game.install_path}</p>
      )}

      {!options && !error && <p>Carregando opções…</p>}
      {options?.savesOnlyHere && (
        <p className="notice warning" role="status">
          Os saves mais novos deste jogo ainda não estão na nuvem. Sincronize na página do jogo
          antes de desinstalar{options.prefixState === 'removable' ? ' e remover o prefixo' : ''}.
        </p>
      )}
      {options?.prefixState === 'removable' && (
        <label className="checkbox-field uninstall-option">
          <input
            type="checkbox"
            checked={removePrefix}
            onChange={(event) => setRemovePrefix(event.target.checked)}
          />
          <span>
            Remover o prefixo do Wine: {options.winePrefix}
            <small>Não pode ser desfeito. Apaga também os jogos salvos sem backup.</small>
          </span>
        </label>
      )}
      {options?.prefixState === 'shared' && (
        <p className="disk-space">
          O prefixo do Wine será mantido porque é compartilhado com outros jogos.
        </p>
      )}
      {options && (
        <label className="checkbox-field uninstall-option">
          <input
            type="checkbox"
            checked={removeSettings}
            onChange={(event) => setRemoveSettings(event.target.checked)}
          />
          <span>
            {window.biblioteca?.usesWine
              ? 'Apagar as configurações e o log deste jogo'
              : 'Apagar o log deste jogo'}
            {window.biblioteca?.usesWine && (
              <small>Esquece o prefixo e a versão do Proton escolhidos.</small>
            )}
          </span>
        </label>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}

      <footer>
        <button
          type="button"
          className="secondary-button"
          autoFocus
          onClick={() => dialog.current?.close()}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="primary-button danger"
          disabled={!options}
          onClick={() => onUninstall({ removePrefix, removeSettings })}
        >
          Desinstalar
        </button>
      </footer>
    </dialog>
  );
}
