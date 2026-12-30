import type { EpicAccount } from './useEpicAccount';

export function AccountsPage({ account }: { account: EpicAccount }) {
  const { connected, loginStarted, operation } = account;
  const available = Boolean(window.biblioteca);
  return (
    <>
      <header className="page-header">
        <h2>Contas</h2>
      </header>
      <div className="panel-list">
        <article className="panel">
          <div className="panel-title">
            <h3>Epic Games</h3>
            <span className={`status ${connected ? 'on' : ''}`.trim()}>
              {!available
                ? 'Disponível só no aplicativo'
                : loginStarted
                  ? 'Login em andamento'
                  : connected === null
                    ? 'Verificando…'
                    : connected
                      ? 'Conectada'
                      : 'Não conectada'}
            </span>
          </div>
          <p>
            {loginStarted
              ? 'Conclua o login na janela da Epic. Sua biblioteca será sincronizada em seguida.'
              : connected
                ? 'Sua biblioteca, as instalações e os jogos usam esta conta. O login feito dentro da loja é separado.'
                : 'Conecte para trazer seus jogos, instalar e jogar. O login feito dentro da loja é separado.'}
          </p>
          <div className="panel-actions">
            {connected ? (
              <>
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
                  disabled={operation !== null || loginStarted}
                  onClick={account.disconnect}
                >
                  {operation === 'disconnect' ? 'Desconectando…' : 'Desconectar neste dispositivo'}
                </button>
              </>
            ) : loginStarted ? (
              <button
                type="button"
                className="secondary-button"
                disabled={operation !== null}
                onClick={account.cancelLogin}
              >
                Cancelar
              </button>
            ) : (
              <button
                type="button"
                className="primary-button"
                disabled={!available || operation !== null || connected === null}
                onClick={account.connect}
              >
                {operation === 'login' ? 'Abrindo login…' : 'Conectar conta Epic'}
              </button>
            )}
          </div>
          {account.message && <p className="notice success" role="status">{account.message}</p>}
          {account.error && <p className="notice error" role="alert">{account.error}</p>}
          <div className="legal-notice">
            <p>
              Usa o Legendary, programa separado sob a licença GPL-3.0-or-later. Código-fonte:{' '}
              <button
                type="button"
                role="link"
                className="link-button"
                disabled={!available}
                onClick={account.openLegendarySource}
              >
                github.com/legendary-gl/legendary
              </button>
              .
            </p>
            <p>
              Este aplicativo não é afiliado à Epic Games nem endossado por ela. O Legendary não é
              um cliente oficial: o uso pode estar sujeito a restrições nos termos da Epic, com
              possível risco para a sua conta.
            </p>
          </div>
        </article>
        <article className="panel">
          <div className="panel-title">
            <h3>Steam</h3>
            <span className="status">Ainda não disponível</span>
          </div>
          <p>A importação da biblioteca Steam ainda não foi feita. A loja já abre pelo menu.</p>
        </article>
      </div>
    </>
  );
}
