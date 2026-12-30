import { useEffect, useState } from 'react';
import { getErrorMessage } from './errors';
import type { Featured } from './types';
import type { Theme } from './useTheme';

const themes: Array<{ id: Theme; name: string; description: string }> = [
  { id: 'impact', name: 'Impacto', description: 'Azul e violeta, com energia' },
  { id: 'clean', name: 'Menta', description: 'Verde, mais leve' },
];

const featuredOptions: Array<{ id: Featured; label: string }> = [
  { id: 'recent', label: 'Jogados recentemente' },
  { id: 'installed', label: 'Instalados, com os recentes primeiro' },
  { id: 'favorites', label: 'Favoritos' },
  { id: 'off', label: 'Desativado' },
];

interface Props {
  theme: Theme;
  featured: Featured;
  onTheme: (theme: Theme) => void;
  onFeatured: (featured: Featured) => void;
}

export function SettingsPage({ theme, featured, onTheme, onFeatured }: Props) {
  const [checking, setChecking] = useState(false);
  const [engine, setEngine] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    void window.biblioteca
      ?.getVersion()
      .then(setVersion)
      .catch((reason: unknown) => console.error('Não foi possível ler a versão.', reason));
  }, []);

  const checkEngine = () => {
    setChecking(true);
    setError(null);
    void window.biblioteca
      ?.checkEpicEngine()
      .then((result) => {
        setEngine(`Versão ${result.version}, pronta para uso`);
        setError(result.updateWarning);
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível preparar o Legendary.', reason);
        setError(getErrorMessage(reason, 'Não foi possível preparar o Legendary.'));
      })
      .finally(() => setChecking(false));
  };

  return (
    <>
      <header className="page-header">
        <h2>Configurações</h2>
      </header>
      <div className="panel-list">
        <article className="panel">
          <h3>Aparência</h3>
          <div className="theme-options" role="group" aria-label="Esquema de cores">
            {themes.map(({ id, name, description }) => (
              <button
                key={id}
                type="button"
                aria-pressed={theme === id}
                onClick={() => onTheme(id)}
              >
                <i className={`theme-swatch ${id}`} />
                <span>
                  <strong>{name}</strong>
                  {description}
                </span>
              </button>
            ))}
          </div>
          <label className="dialog-field">
            Destaque da biblioteca
            <select
              value={featured}
              onChange={(event) => onFeatured(event.target.value as Featured)}
            >
              {featuredOptions.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </article>
        <article className="panel">
          <div className="panel-title">
            <h3>Legendary</h3>
            {engine && <span className="status on">{engine}</span>}
          </div>
          <p>
            Programa que conversa com a Epic para baixar e abrir seus jogos. O OneShelf o baixa e
            atualiza sozinho; use o botão se algo não estiver funcionando.
          </p>
          <div className="panel-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={!window.biblioteca || checking}
              onClick={checkEngine}
            >
              {checking ? 'Verificando…' : 'Instalar ou verificar'}
            </button>
          </div>
          {error && <p className="notice error" role="alert">{error}</p>}
        </article>
        <article className="panel">
          <div className="panel-title">
            <h3>Sobre o OneShelf</h3>
            {version && <span className="status">Versão {version}</span>}
          </div>
          <p>
            Suas bibliotecas de jogos em uma prateleira só. Distribuído sob a licença MIT, sem
            afiliação com as lojas exibidas.
          </p>
        </article>
      </div>
    </>
  );
}
