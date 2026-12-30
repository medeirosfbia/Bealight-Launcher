import { useState } from 'react';
import type { SteamAccount } from './useSteamAccount';

export function SteamPanel({ account }: { account: SteamAccount }) {
  const { connected, localAccount, operation } = account;
  const [key, setKey] = useState('');
  const [steamId, setSteamId] = useState('');
  const available = Boolean(window.biblioteca);

  return (
    <article className="panel">
      <div className="panel-title">
        <h3>Steam</h3>
        <span className={`status ${connected ? 'on' : ''}`.trim()}>
          {!available
            ? 'Disponível só no aplicativo'
            : connected === null
              ? 'Verificando…'
              : connected
                ? 'Conectada'
                : 'Não conectada'}
        </span>
      </div>
      {connected ? (
        <>
          <p>
            Seus jogos e o tempo jogado vêm desta conta. Instalar e jogar acontecem pelo programa da
            Steam. Da família, só aparecem os já instalados.
          </p>
          <div className="panel-actions">
            <button
              type="button"
              className="primary-button"
              disabled={operation !== null}
              onClick={() => void account.synchronize()}
            >
              {operation === 'sync' ? 'Sincronizando…' : 'Sincronizar biblioteca'}
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={operation !== null}
              onClick={account.disconnect}
            >
              Desconectar neste dispositivo
            </button>
          </div>
        </>
      ) : (
        <form
          className="steam-form"
          onSubmit={(event) => {
            event.preventDefault();
            void account.connect(key, localAccount?.steamId ?? steamId).then((done) => {
              if (done) {
                setKey('');
              }
            });
          }}
        >
          <ol>
            <li>
              Abra a{' '}
              <button
                type="button"
                role="link"
                className="link-button"
                disabled={!available}
                onClick={account.openKeyPage}
              >
                página da chave da Steam
              </button>{' '}
              e entre na sua conta.
            </li>
            <li>Se ela pedir um domínio, escreva “localhost” e confirme.</li>
            <li>Copie a chave e cole aqui.</li>
          </ol>
          <label className="dialog-field">
            Chave da Steam
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              required
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
          </label>
          {localAccount ? (
            <p className="status">
              Conta encontrada neste computador: {localAccount.name ?? localAccount.steamId}
            </p>
          ) : (
            <label className="dialog-field">
              SteamID (17 números, em Detalhes da conta na Steam)
              <input
                inputMode="numeric"
                autoComplete="off"
                required
                value={steamId}
                onChange={(event) => setSteamId(event.target.value)}
              />
            </label>
          )}
          <div className="panel-actions">
            <button
              type="submit"
              className="primary-button"
              disabled={!available || operation !== null || connected === null}
            >
              {operation === 'connect' ? 'Buscando seus jogos…' : 'Conectar conta Steam'}
            </button>
          </div>
        </form>
      )}
      <div className="legal-notice">
        <p>
          A chave fica cifrada neste computador e só é enviada à Steam. Não a compartilhe: ela dá
          acesso aos dados da sua conta. Este aplicativo não é afiliado à Valve.
        </p>
      </div>
    </article>
  );
}
