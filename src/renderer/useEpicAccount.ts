import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from './errors';
import type { EpicSyncResult, Page } from './types';

export type EpicAccount = ReturnType<typeof useEpicAccount>;

export function useEpicAccount(page: Page['name'], onSynced: () => void) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [loginStarted, setLoginStarted] = useState(false);
  const [operation, setOperation] = useState<'login' | 'sync' | 'disconnect' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loginMonitor = useRef(0);
  const initialSync = useRef(false);
  const statusFailed = useRef(false);

  const synchronize = async () => {
    if (!window.biblioteca) {
      setError('A sincronização da Epic exige o aplicativo Electron.');
      return;
    }
    setOperation('sync');
    setError(null);
    setMessage(null);
    let result: EpicSyncResult;
    try {
      result = await window.biblioteca.syncEpicLibrary();
    } catch (reason) {
      console.error('Não foi possível sincronizar a biblioteca Epic.', reason);
      setError(getErrorMessage(reason, 'Não foi possível sincronizar a biblioteca Epic.'));
      return;
    } finally {
      setOperation(null);
    }
    setMessage(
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
        setMessage(null);
        setError(result.loginError ?? 'O login foi encerrado antes de conectar a conta Epic.');
        return;
      } catch (reason) {
        console.error('Não foi possível verificar o login Epic.', reason);
        setLoginStarted(false);
        setError(getErrorMessage(reason, 'Não foi possível verificar o login Epic.'));
        return;
      }
    }
    if (monitorId === loginMonitor.current) {
      setLoginStarted(false);
      setError('O login Epic excedeu o tempo limite.');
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
        if (result.loginError || statusFailed.current) {
          setError(result.loginError);
        }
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
        statusFailed.current = true;
        setConnected(false);
        setError(getErrorMessage(reason, 'Não foi possível consultar a conexão Epic.'));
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
    setError(null);
    setMessage(null);
    void window.biblioteca
      .beginEpicLogin()
      .then(() => {
        setLoginStarted(true);
        void monitorLogin(++loginMonitor.current);
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível iniciar a conexão Epic.', reason);
        setError(getErrorMessage(reason, 'Não foi possível iniciar a conexão Epic.'));
      })
      .finally(() => setOperation(null));
  };

  const cancelLogin = () => {
    loginMonitor.current += 1;
    void window.biblioteca
      ?.cancelEpicLogin()
      .then(() => {
        setLoginStarted(false);
        setError(null);
        setMessage('Conexão cancelada.');
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível cancelar a conexão Epic.', reason);
        setError('Não foi possível cancelar a conexão Epic.');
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
    setError(null);
    setMessage(null);
    void window.biblioteca
      .disconnectEpic()
      .then(() => {
        setConnected(false);
        setMessage('Conta desconectada. Sua biblioteca local foi preservada.');
      })
      .catch((reason: unknown) => {
        console.error('Não foi possível desconectar a conta Epic.', reason);
        setError(getErrorMessage(reason, 'Não foi possível desconectar a conta Epic.'));
      })
      .finally(() => setOperation(null));
  };

  const openLegendarySource = () => {
    void window.biblioteca?.openExternalLink('legendary-source').catch((reason: unknown) => {
      console.error('Não foi possível abrir o link do Legendary.', reason);
      setError('Não foi possível abrir o link no navegador.');
    });
  };

  return {
    connected,
    loginStarted,
    operation,
    message,
    error,
    synchronize,
    connect,
    cancelLogin,
    disconnect,
    openLegendarySource,
  };
}
