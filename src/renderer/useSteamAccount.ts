import { useEffect, useState } from 'react';
import { getErrorMessage } from './errors';
import type { Notify } from './Toasts';
import type { SteamConnection, SteamSyncResult } from './types';

export type SteamAccount = ReturnType<typeof useSteamAccount>;

export function useSteamAccount(notify: Notify, onSynced: () => void) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [localAccount, setLocalAccount] = useState<SteamConnection['localAccount']>(null);
  const [operation, setOperation] = useState<'connect' | 'sync' | 'disconnect' | null>(null);

  useEffect(() => {
    if (!window.biblioteca) {
      setConnected(false);
      return;
    }
    void window.biblioteca
      .getSteamStatus()
      .then((status) => {
        setConnected(status.connected);
        setLocalAccount(status.localAccount);
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível consultar a conexão Steam.', reason);
        setConnected(false);
        notify('error', getErrorMessage(reason, 'Não foi possível consultar a conexão Steam.'));
      });
  }, []);

  const run = async (
    name: 'connect' | 'sync' | 'disconnect',
    task: () => Promise<void>,
    failure: string,
  ) => {
    setOperation(name);
    try {
      await task();
      return true;
    } catch (reason) {
      console.error(failure, reason);
      notify('error', getErrorMessage(reason, failure));
      return false;
    } finally {
      setOperation(null);
    }
  };

  const showResult = ({ added, warning }: SteamSyncResult) => {
    notify(
      'success',
      [
        added > 0
          ? `Steam sincronizada: ${added} ${added === 1 ? 'jogo novo' : 'jogos novos'}.`
          : 'Steam sincronizada. Nenhum jogo novo.',
        warning,
      ]
        .filter(Boolean)
        .join(' '),
    );
    onSynced();
  };

  const connect = (key: string, steamId: string) =>
    run(
      'connect',
      async () => {
        const result = await window.biblioteca!.connectSteam({ key, steamId });
        setConnected(true);
        showResult(result);
      },
      'Não foi possível conectar a conta Steam.',
    );

  const synchronize = () =>
    run(
      'sync',
      async () => showResult(await window.biblioteca!.syncSteamLibrary()),
      'Não foi possível sincronizar a biblioteca Steam.',
    );

  const disconnect = () => {
    if (
      !window.confirm(
        'Remover a chave da Steam deste dispositivo? Os jogos já importados continuam na biblioteca.',
      )
    ) {
      return;
    }
    void run(
      'disconnect',
      async () => {
        await window.biblioteca!.disconnectSteam();
        setConnected(false);
        notify('success', 'Chave removida. Sua biblioteca local foi preservada.');
      },
      'Não foi possível desconectar a conta Steam.',
    );
  };

  const openKeyPage = () => {
    void window.biblioteca?.openExternalLink('steam-api-key').catch((reason: unknown) => {
      console.error('Não foi possível abrir a página da Steam.', reason);
      notify('error', 'Não foi possível abrir o link no navegador.');
    });
  };

  return {
    connected,
    localAccount,
    operation,
    connect,
    synchronize,
    disconnect,
    openKeyPage,
  };
}
