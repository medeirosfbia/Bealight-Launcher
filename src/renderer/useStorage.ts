import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notify } from './Toasts';
import type { StorageInfo } from './types';

export type StorageState = ReturnType<typeof useStorage>;

// O disco leva alguns segundos para devolver o espaço de arquivos apagados.
const SETTLE_MS = 35000;
const MAX_FAILURES = 3;

export function useStorage(refresh: number, notify: Notify) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [lookup, setLookup] = useState<{ done: number; total: number } | null>(null);
  // Jogos que a loja não soube informar; não adianta perguntar de novo.
  const [unknown, setUnknown] = useState<ReadonlySet<number>>(new Set());
  const stopped = useRef(false);

  const reload = useCallback(async () => {
    try {
      const result = await window.biblioteca?.getStorage();
      if (result) {
        setInfo(result);
        setFailed(false);
      }
    } catch (error) {
      console.error('Não foi possível verificar o armazenamento.', error);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void reload();
    const timer = window.setTimeout(() => void reload(), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [refresh, reload]);

  useEffect(() => {
    const handler = () => void reload();
    window.addEventListener('focus', handler);
    return () => window.removeEventListener('focus', handler);
  }, [reload]);

  // Pergunta à Epic, um a um, o tamanho dos jogos que ainda não têm.
  const findSizes = async (gameIds: number[]) => {
    if (!window.biblioteca || lookup) {
      return;
    }
    stopped.current = false;
    let failures = 0;
    setLookup({ done: 0, total: gameIds.length });
    for (const [index, id] of gameIds.entries()) {
      if (stopped.current) {
        break;
      }
      try {
        const size = await window.biblioteca.getEpicGameSize(id);
        failures = 0;
        if (size) {
          setInfo(
            (current) =>
              current && {
                ...current,
                sizes: {
                  ...current.sizes,
                  [id]: { ...current.sizes[id], download: size.downloadSize, disk: size.diskSize },
                },
              },
          );
        } else {
          setUnknown((current) => new Set(current).add(id));
        }
      } catch (error) {
        console.error('Não foi possível consultar o tamanho de um jogo.', error);
        failures += 1;
        if (failures === MAX_FAILURES) {
          notify('error', 'A busca de tamanhos parou. Tente de novo mais tarde.');
          break;
        }
      }
      setLookup({ done: index + 1, total: gameIds.length });
    }
    setLookup(null);
  };

  return {
    info,
    failed,
    lookup,
    unknown,
    findSizes,
    stopFinding: () => {
      stopped.current = true;
    },
  };
}
