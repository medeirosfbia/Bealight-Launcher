import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';

export type ToastKind = 'success' | 'error';
export type Notify = (kind: ToastKind, text: string) => void;

interface ToastData {
  id: number;
  kind: ToastKind;
  text: string;
}

const MAX_TOASTS = 4;

// Erros e textos longos ficam mais tempo na tela.
export function getToastDuration({ kind, text }: Pick<ToastData, 'kind' | 'text'>): number {
  return Math.max(kind === 'error' ? 10_000 : 6_000, text.length * 80);
}

export function useToasts() {
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const lastId = useRef(0);
  // Repetir um aviso renova o que já está na tela, em vez de empilhar cópias.
  const notify = useCallback<Notify>((kind, text) => {
    const toast = { id: ++lastId.current, kind, text };
    setToasts((current) =>
      [...current.filter((item) => item.text !== text), toast].slice(-MAX_TOASTS),
    );
  }, []);
  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);
  return { toasts, notify, dismiss };
}

function Toast({ toast, onDismiss }: { toast: ToastData; onDismiss: (id: number) => void }) {
  const [held, setHeld] = useState(false);
  const [windowActive, setWindowActive] = useState(() => document.hasFocus());

  useEffect(() => {
    const update = () => setWindowActive(document.hasFocus());
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
    };
  }, []);

  // O tempo só conta com a janela ativa: quem estava em outro programa, ou jogando,
  // ainda encontra o aviso ao voltar.
  useEffect(() => {
    if (held || !windowActive) {
      return;
    }
    const timer = window.setTimeout(() => onDismiss(toast.id), getToastDuration(toast));
    return () => window.clearTimeout(timer);
  }, [held, windowActive, toast, onDismiss]);

  return (
    <div
      className={`toast ${toast.kind}`}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <p>{toast.text}</p>
      <button type="button" aria-label="Fechar aviso" onClick={() => onDismiss(toast.id)}>
        <Icon name="close" />
      </button>
    </div>
  );
}

interface Props {
  toasts: ToastData[];
  onDismiss: (id: number) => void;
}

export function Toasts({ toasts, onDismiss }: Props) {
  return toasts.map((toast) => <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />);
}
