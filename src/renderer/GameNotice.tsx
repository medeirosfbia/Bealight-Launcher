export interface GameRun {
  gameId: number;
  title: string;
  state: 'starting' | 'running' | 'ended' | 'failed';
  message: string | null;
  step: string | null;
}

interface Props {
  run: GameRun;
  onStop: () => void;
  onOpenLog: () => void;
  onClose: () => void;
}

export function GameNotice({ run, onStop, onOpenLog, onClose }: Props) {
  const failed = run.state === 'failed';
  return (
    <div className={`game-notice ${failed ? 'failed' : ''}`.trim()} role="alert">
      <strong>{failed ? `${run.title} não abriu` : `${run.title} mostrou um aviso`}</strong>
      <p>{run.message}</p>
      <div className="notice-actions">
        {!failed && (
          <button type="button" className="secondary-button" onClick={onStop}>
            Encerrar jogo
          </button>
        )}
        {failed && (
          <button type="button" className="secondary-button" onClick={onOpenLog}>
            Abrir log
          </button>
        )}
        <button type="button" className="secondary-button" onClick={onClose}>
          Fechar
        </button>
      </div>
    </div>
  );
}
