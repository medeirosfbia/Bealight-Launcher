import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from './errors';
import type { Notify } from './Toasts';
import type { EpicSyncResult, Page } from './types';

export type EpicAccount = ReturnType<typeof useEpicAccount>;

export function useEpicAccount(page: Page['name'], notify: Notify, onSynced: () => void) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [loginStarted, setLoginStarted] = useState(false);
  const [operation, setOperation] = useState<'login' | 'sync' | 'disconnect' | null>(null);
  const loginMonitor = useRef(0);
  const initialSync = useRef(false);
  const statusFailed = useRef(false);

  const synchronize = async () => {
    if (!window.biblioteca) {
      notify('error', 'A sincronização da Epic exige o aplicativo Electron.');
      return;
    }
    setOperation('sync');
    let result: EpicSyncResult;
    try {
      result = await window.biblioteca.syncEpicLibrary();
    } catch (reason) {
      console.error('Não foi possível sincronizar a biblioteca Epic.', reason);
      notify('error', getErrorMessage(reason, 'Não foi possível sincronizar a biblioteca Epic.'));
      return;
    } finally {
      setOperation(null);
    }
    notify(
      'success',
      result.added > 0
        ? `Epic sincronizada: ${result.added} ${result.added === 1 ? 'novo item' : 'novos itens'}.`
        : 'Epic sincronizada. Nenhum jogo novo.',
    );
    onSynced();
  };

  const monitorLogin = async (monitorId: number) => {
    if (!window.biblioteca) {
      return;
    }
    for (let attempt = 0; attempt < 300; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
      if (monitorId !== loginMonitor.current) {
        return;
      }
      try {
        const result = await window.biblioteca.getEpicStatus();
        if (result.loginInProgress) {
          continue;
        }
        setLoginStarted(false);
        if (result.connected) {
          setConnected(true);
          initialSync.current = true;
          await synchronize();
          return;
        }
        notify('error', result.loginError ?? 'O login foi encerrado antes de conectar a conta Epic.');
        return;
      } catch (reason) {
        console.error('Não foi possível verificar o login Epic.', reason);
        setLoginStarted(false);
        notify('error', getErrorMessage(reason, 'Não foi possível verificar o login Epic.'));
        return;
      }
    }
    if (monitorId === loginMonitor.current) {
      setLoginStarted(false);
      notify('error', 'O login Epic excedeu o tempo limite.');
      void window.biblioteca.cancelEpicLogin();
    }
  };

  useEffect(() => {
    if (page === 'store') {
      return;
    }
    if (!window.biblioteca) {
      setConnected(false);
      return;
    }
    void window.biblioteca
      .getEpicStatus()
      .then((result) => {
        setConnected(result.connected);
        statusFailed.current = false;
        if (result.loginInProgress && !loginStarted) {
          setLoginStarted(true);
          void monitorLogin(++loginMonitor.current);
        }
        if (
          result.connected &&
          !result.loginInProgress &&
          !result.lastSync &&
          !initialSync.current
        ) {
          initialSync.current = true;
          void synchronize();
        }
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível consultar a conexão Epic.', reason);
        setConnected(false);
        // Consultada a cada troca de página; a mesma falha só precisa ser dita uma vez.
        if (!statusFailed.current || page === 'accounts') {
          notify('error', getErrorMessage(reason, 'Não foi possível consultar a conexão Epic.'));
        }
        statusFailed.current = true;
      });
  }, [page]);

  useEffect(() => () => {
    loginMonitor.current += 1;
  }, []);

  const connect = () => {
    if (!window.biblioteca) {
      return;
    }
    setOperation('login');
    void window.biblioteca
      .beginEpicLogin()
      .then(() => {
        setLoginStarted(true);
        void monitorLogin(++loginMonitor.current);
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível iniciar a conexão Epic.', reason);
        notify('error', getErrorMessage(reason, 'Não foi possível iniciar a conexão Epic.'));
      })
      .finally(() => setOperation(null));
  };

  const cancelLogin = () => {
    loginMonitor.current += 1;
    void window.biblioteca
      ?.cancelEpicLogin()
      .then(() => {
        setLoginStarted(false);
        notify('success', 'Conexão cancelada.');
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível cancelar a conexão Epic.', reason);
        notify('error', 'Não foi possível cancelar a conexão Epic.');
      });
  };

  const disconnect = () => {
    if (
      !window.biblioteca ||
      !window.confirm(
        'Desconectar a conta Epic deste dispositivo? Os jogos e o histórico local serão preservados.',
      )
    ) {
      return;
    }
    setOperation('disconnect');
    void window.biblioteca
      .disconnectEpic()
      .then(() => {
        setConnected(false);
        notify('success', 'Conta desconectada. Sua biblioteca local foi preservada.');
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível desconectar a conta Epic.', reason);
        notify('error', getErrorMessage(reason, 'Não foi possível desconectar a conta Epic.'));
      })
      .finally(() => setOperation(null));
  };

  const openLegendarySource = () => {
    void window.biblioteca?.openExternalLink('legendary-source').catch((reason: unknown) => {
      console.error('Não foi possível abrir o link do Legendary.', reason);
      notify('error', 'Não foi possível abrir o link no navegador.');
    });
  };

  return {
    connected,
    loginStarted,
    operation,
    synchronize,
    connect,
    cancelLogin,
    disconnect,
    openLegendarySource,
  };
}
