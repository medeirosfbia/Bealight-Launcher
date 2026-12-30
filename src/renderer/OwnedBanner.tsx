import { useState } from 'react';
import { Icon } from './icons';
import { storeNames, type OwnedCopy, type Ownership } from './types';

interface Props {
  ownership: Ownership;
  onOpenGame: (gameId: number) => void;
}

const formatList = (items: string[]) =>
  new Intl.ListFormat('pt-BR').format([...new Set(items)]);

function describeProduct(copies: OwnedCopy[]): string {
  const bought = copies.filter((copy) => !copy.family);
  return bought.length === 0
    ? 'Você já pode jogar este jogo pela Família Steam'
    : `Você já tem este jogo ${formatList(
        bought.map((copy) => `na ${storeNames[copy.platform]}`),
      )}`;
}

function describeList({ kind, total, games }: Ownership): string {
  const place = kind === 'cart' ? 'no carrinho' : 'neste pacote';
  // Emprestado pela família não é o mesmo que comprado.
  const have = games.some((copies) => copies.every((copy) => copy.family))
    ? 'já tem ou pode jogar pela família'
    : 'já tem';
  if (total === 1) {
    return `Você ${have} o jogo que está ${place}`;
  }
  return games.length === total
    ? `Você ${have} todos os ${total} jogos que estão ${place}`
    : `Você ${have} ${games.length} dos ${total} itens que estão ${place}`;
}

const describeStores = (copies: OwnedCopy[]) =>
  formatList(copies.map((copy) => (copy.family ? 'Família Steam' : storeNames[copy.platform])));

// Montado com uma key por conteúdo: fechar vale só para o que está na tela.
export function OwnedBanner({ ownership, onOpenGame }: Props) {
  const [closed, setClosed] = useState(false);
  if (closed) {
    return null;
  }
  const isProduct = ownership.kind === 'product';
  const [copies] = ownership.games;
  return (
    <div className="owned-banner" role="status">
      <div>
        <strong>{isProduct ? describeProduct(copies) : describeList(ownership)}</strong>
        {isProduct && copies.every((copy) => !copy.sameTitle) && (
          <p>Na sua biblioteca: “{copies[0].title}”. Confira se a edição é a mesma.</p>
        )}
        {!isProduct && (
          <ul>
            {ownership.games.map((game) => (
              <li key={game[0].id}>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => onOpenGame(game[0].id)}
                >
                  {game[0].title}
                </button>
                {` (${describeStores(game)})`}
              </li>
            ))}
          </ul>
        )}
      </div>
      {isProduct && (
        <button
          type="button"
          className="secondary-button"
          onClick={() => onOpenGame(copies[0].id)}
        >
          Ver na biblioteca
        </button>
      )}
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
