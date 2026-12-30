import { useLayoutEffect } from 'react';
import { useStoredChoice } from './useStoredChoice';

export type Theme = 'clean' | 'impact';

export function useTheme() {
  const [theme, setTheme] = useStoredChoice<Theme>(
    'oneshelf.color-scheme',
    ['impact', 'clean'],
    'impact',
  );
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return [theme, setTheme] as const;
}
