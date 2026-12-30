import { useState } from 'react';

// Preferência de aparência guardada só neste computador. Um valor desconhecido vira o padrão.
export function useStoredChoice<T extends string>(key: string, choices: readonly T[], initial: T) {
  const [choice, setChoice] = useState<T>(
    () => choices.find((item) => item === localStorage.getItem(key)) ?? initial,
  );
  const choose = (next: T) => {
    localStorage.setItem(key, next);
    setChoice(next);
  };
  return [choice, choose] as const;
}
