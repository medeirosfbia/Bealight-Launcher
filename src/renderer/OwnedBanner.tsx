import { useState } from 'react';
import { Icon } from './icons';
import { storeNames, type OwnedCopy } from './types';

interface Props {
  copies: OwnedCopy[];
  onOpenGame: (gameId: number) => void;
}

function describeCopies(copies: OwnedCopy[]): string {
  const bought = copies.filter((copy) => !copy.family);
  if (bought.length === 0) {
    return 'Você já pode jogar este jogo pela Família Steam';
  }
  const stores = [...new Set(bought.map((copy) => `na ${storeNames[copy.platform]}`))];
  return `Você já tem este jogo ${new Intl.ListFormat('pt-BR').format(stores)}`;
}

// Montado com uma key por jogo: fechar vale só para o que está na tela.
export function OwnedBanner({ copies, onOpenGame }: Props) {
  const [closed, setClosed] = useState(false);
  if (closed) {
    return null;
  }
  const renamed = copies.every((copy) => !copy.sameTitle);
  return (
    <div className="owned-banner" role="status">
      <div>
        <strong>{describeCopies(copies)}</strong>
        {renamed && (
          <p>Na sua biblioteca: “{copies[0].title}”. Confira se a edição é a mesma.</p>
        )}
      </div>
      <button
        type="button"
        className="secondary-button"
        onClick={() => onOpenGame(copies[0].id)}
      >
        Ver na biblioteca
      </button>
      <button
        type="button"
        className="close-button"
        aria-label="Fechar aviso"
        onClick={() => setClosed(true)}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
