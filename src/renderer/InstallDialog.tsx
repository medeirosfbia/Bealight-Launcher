import { useEffect, useRef, useState } from 'react';
import { Cover } from './Cover';
import type { EpicGameSize } from './EpicGameDetails';
import { getErrorMessage } from './errors';
import { formatSize } from './format';

export interface WineSettings {
  winePrefix: string;
  protonPath: string;
}

export interface InstallChoice extends WineSettings {
  installDirectory: string;
}

export interface InstallOptions extends InstallChoice {
  // Sem o Wine, os campos dele não vêm preenchidos.
  usesWine: boolean;
  defaultPrefix: string;
  sharedPrefix: string;
  protonVersions: Array<{ path: string; name: string }>;
  umuAvailable: boolean;
}

interface FolderFieldProps {
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  onError: (message: string) => void;
}

function FolderField({ label, value, disabled, onChange, onError }: FolderFieldProps) {
  const chooseFolder = () => {
    void window.biblioteca
      ?.chooseDirectory(value)
      .then((selected) => selected && onChange(selected))
      .catch((error: unknown) => {
        console.error('Não foi possível escolher a pasta.', error);
        onError(getErrorMessage(error, 'Não foi possível escolher a pasta.'));
      });
  };
  return (
    <label className="dialog-field">
      <span>{label}</span>
      <span className="folder-field">
        <input type="text" readOnly value={value} title={value} disabled={disabled} />
        <button
          type="button"
          className="secondary-button"
          disabled={disabled}
          onClick={chooseFolder}
        >
          Escolher…
        </button>
      </span>
    </label>
  );
}

interface Props {
  mode: 'install' | 'settings';
  game: { id: number; title: string; cover_url: string | null; portrait_url: string | null };
  onClose: () => void;
  onInstall: (choice: InstallChoice) => void;
}

export function InstallDialog({ mode, game, onClose, onInstall }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<InstallOptions | null>(null);
  const [choice, setChoice] = useState<InstallChoice | null>(null);
  const [size, setSize] = useState<EpicGameSize | null>(null);
  const [loadingSize, setLoadingSize] = useState(mode === 'install');
  const [disk, setDisk] = useState<{ free: number; total: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    void window.biblioteca
      ?.getEpicInstallOptions(game.id)
      .then((result) => {
        if (active) {
          setOptions(result);
          setChoice(result);
        }
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível carregar as opções de instalação.', reason);
        if (active) {
          setError(getErrorMessage(reason, 'Não foi possível carregar as opções.'));
        }
      });
    if (mode === 'install') {
      void window.biblioteca
        ?.getEpicGameSize(game.id)
        .then((result) => active && setSize(result))
        .catch((reason: unknown) => {
          // Sem o tamanho ainda é possível instalar.
          console.error('Não foi possível consultar o tamanho do jogo.', reason);
        })
        .finally(() => active && setLoadingSize(false));
    }
    return () => {
      active = false;
    };
  }, [game.id, mode]);

  const installDirectory = choice?.installDirectory;
  useEffect(() => {
    if (mode !== 'install' || !installDirectory) {
      return;
    }
    let active = true;
    setDisk(null);
    void window.biblioteca
      ?.getDiskSpace(installDirectory)
      .then((result) => active && setDisk(result))
      .catch((reason: unknown) => {
        console.error('Não foi possível consultar o espaço em disco.', reason);
      });
    return () => {
      active = false;
    };
  }, [installDirectory, mode]);

  const update = (change: Partial<InstallChoice>) =>
    setChoice((current) => current && { ...current, ...change });

  const confirm = () => {
    if (!choice) {
      return;
    }
    const { winePrefix, protonPath } = choice;
    if (mode === 'install') {
      onInstall({ installDirectory: choice.installDirectory, winePrefix, protonPath });
      return;
    }
    setSaving(true);
    setError(null);
    void window.biblioteca
      ?.saveEpicGameSettings(game.id, { winePrefix, protonPath })
      .then(onClose)
      .catch((reason: unknown) => {
        console.error('Não foi possível salvar as opções do jogo.', reason);
        setError(getErrorMessage(reason, 'Não foi possível salvar as opções.'));
        setSaving(false);
      });
  };

  const sizeText = (bytes: number | undefined) =>
    bytes !== undefined ? formatSize(bytes) : loadingSize ? 'Calculando…' : 'Não informado';
  const remaining = disk && size ? disk.free - size.diskSize : null;
  const usesSharedPrefix = Boolean(options && choice?.winePrefix === options.sharedPrefix);

  const wineFields = options?.usesWine && choice && (
    <div className="wine-options">
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={usesSharedPrefix}
          onChange={(event) =>
            update({
              winePrefix: event.target.checked ? options.sharedPrefix : options.defaultPrefix,
            })
          }
        />
        Usar um prefixo compartilhado com outros jogos
      </label>
      <FolderField
        label="Prefixo do Wine (configurações e saves do Windows)"
        value={choice.winePrefix}
        disabled={usesSharedPrefix}
        onChange={(winePrefix) => update({ winePrefix })}
        onError={setError}
      />
      <label className="dialog-field">
        <span>Versão do Proton</span>
        <select
          value={choice.protonPath}
          onChange={(event) => update({ protonPath: event.target.value })}
        >
          {options.protonVersions.map((version) => (
            <option key={version.path} value={version.path}>
              {version.name}
            </option>
          ))}
          <option value="">Automático (baixa o UMU-Proton ao jogar)</option>
        </select>
      </label>
    </div>
  );

  return (
    <dialog
      ref={dialog}
      className="install-dialog"
      aria-labelledby="install-dialog-title"
      onClose={onClose}
    >
      <header>
        <Cover
          url={game.portrait_url ?? game.cover_url}
          label=""
          widths={[160, 320]}
          sizes="72px"
        />
        <div>
          <p className="dialog-kind">{mode === 'install' ? 'Instalar' : 'Opções do Wine'}</p>
          <h3 id="install-dialog-title">{game.title}</h3>
        </div>
      </header>

      {mode === 'install' && (
        <dl className="game-facts">
          <div>
            <dt>Tamanho do download</dt>
            <dd>{sizeText(size?.downloadSize)}</dd>
          </div>
          <div>
            <dt>Tamanho instalado</dt>
            <dd>{sizeText(size?.diskSize)}</dd>
          </div>
        </dl>
      )}

      {!choice && !error && <p>Carregando opções…</p>}
      {choice && mode === 'install' && (
        <div>
          <FolderField
            label="Instalar em"
            value={choice.installDirectory}
            onChange={(directory) => update({ installDirectory: directory })}
            onError={setError}
          />
          {disk && (
            <p className="disk-space">
              Livre: {formatSize(disk.free)} de {formatSize(disk.total)}
              {remaining !== null && remaining >= 0 &&
                ` · Após instalar: ${formatSize(remaining)}`}
            </p>
          )}
          {remaining !== null && remaining < 0 && (
            <p className="notice warning" role="alert">
              Faltam {formatSize(-remaining)} para instalar o jogo nesta pasta.
            </p>
          )}
        </div>
      )}
      {options?.usesWine && !options.umuAvailable && (
        <p className="notice warning" role="status">
          O umu-launcher não foi encontrado. O jogo pode ser instalado, mas só
          abrirá depois que você instalar o umu-run.
        </p>
      )}
      {wineFields && (mode === 'install' ? (
        <details>
          <summary>Configurações do Wine</summary>
          {wineFields}
        </details>
      ) : wineFields)}
      {error && <p className="notice error" role="alert">{error}</p>}

      <footer>
        <button
          type="button"
          className="secondary-button"
          onClick={() => dialog.current?.close()}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="primary-button"
          disabled={!choice || saving}
          onClick={confirm}
        >
          {mode === 'install' ? 'Instalar' : 'Salvar'}
        </button>
      </footer>
    </dialog>
  );
}
