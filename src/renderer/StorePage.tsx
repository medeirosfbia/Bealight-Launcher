import { useEffect, useRef, useState } from 'react';
import { getErrorMessage } from './errors';
import { Icon } from './icons';
import { OwnedBanner } from './OwnedBanner';
import { storeNames, type StoreAction, type StoreId, type StoreState } from './types';

// A página da loja é desenhada pelo processo principal por cima de ".store-frame".
// Aqui só ficam a barra e a posição dela.
interface Props {
  store: StoreId;
  onOpenGame: (gameId: number) => void;
}

export function StorePage({ store, onOpenGame }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<StoreState | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const element = frame.current;
    if (!window.biblioteca || !element) {
      setFailure('As lojas só abrem no aplicativo.');
      return;
    }
    const api = window.biblioteca;
    const place = () => {
      const { x, y, width, height } = element.getBoundingClientRect();
      void api.showStore(store, { x, y, width, height }).catch((error: unknown) => {
        console.error('Não foi possível abrir a loja.', error);
        setFailure(getErrorMessage(error, 'Não foi possível abrir a loja.'));
      });
    };
    const unsubscribe = api.onStoreState((next) => {
      if (next.storeId === store) {
        setState(next);
      }
    });
    // Observa também o tamanho da janela: o zoom muda a escala sem mudar o elemento.
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener('resize', place);
    return () => {
      unsubscribe();
      observer.disconnect();
      window.removeEventListener('resize', place);
      void api.hideStore();
    };
  }, [store]);

  const navigate = (action: StoreAction) => {
    void window.biblioteca?.navigateStore(store, action).catch((error: unknown) => {
      console.error('Não foi possível navegar na loja.', error);
    });
  };
  const error = failure ?? state?.error;

  return (
    <section className="store-page" aria-label={`Loja ${storeNames[store]}`}>
      <div className="store-bar">
        <button type="button" aria-label="Voltar" title="Voltar" disabled={!state?.canGoBack} onClick={() => navigate('back')}>
          <Icon name="back" />
        </button>
        <button type="button" aria-label="Avançar" title="Avançar" disabled={!state?.canGoForward} onClick={() => navigate('forward')}>
          <Icon name="forward" />
        </button>
        <button type="button" aria-label="Recarregar" title="Recarregar" onClick={() => navigate('reload')}>
          <Icon name="reload" />
        </button>
        <button type="button" aria-label="Início da loja" title="Início da loja" onClick={() => navigate('home')}>
          <Icon name="home" />
        </button>
        <p className="store-address">
          <strong>{state?.host || storeNames[store]}</strong>
          <span>{state?.loading ? 'Carregando…' : state?.title}</span>
        </p>
        <button type="button" className="store-external" onClick={() => navigate('browser')}>
          <Icon name="external" />
          Abrir no navegador
        </button>
      </div>
      {state && state.owned.length > 0 && (
        <OwnedBanner
          key={state.owned.map(({ id }) => id).join()}
          copies={state.owned}
          onOpenGame={onOpenGame}
        />
      )}
      <div className="store-frame" ref={frame}>
        {error ? (
          <div className="store-failure" role="alert">
            <p>{error}</p>
            <button type="button" className="primary-button" onClick={() => navigate('reload')}>
              Tentar de novo
            </button>
          </div>
        ) : (
          <p className="loading">Abrindo a loja…</p>
        )}
      </div>
    </section>
  );
}
