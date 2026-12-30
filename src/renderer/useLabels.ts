import { useEffect, useState } from 'react';
import type { Labels } from './types';

export function useLabels(refresh: number): Labels | null {
  const [labels, setLabels] = useState<Labels | null>(null);
  useEffect(() => {
    let active = true;
    void window.biblioteca
      ?.listLabels()
      .then((result) => active && setLabels(result))
      .catch((error: unknown) => {
        console.error('Não foi possível carregar as categorias.', error);
      });
    return () => {
      active = false;
    };
  }, [refresh]);
  return labels;
}
