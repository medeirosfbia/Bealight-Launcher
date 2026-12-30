import { InstallDialog } from './InstallDialog';
import type { Game } from './types';
import { UninstallDialog } from './UninstallDialog';
import type { GameActions } from './useGameActions';

export interface GameDialog {
  kind: 'install' | 'settings' | 'uninstall';
  game: Game;
}

interface Props {
  dialog: GameDialog;
  actions: GameActions;
  onClose: () => void;
}

// Os mesmos diálogos servem à página do jogo e ao menu do botão direito.
export function GameDialogs({ dialog: { kind, game }, actions, onClose }: Props) {
  return kind === 'uninstall' ? (
    <UninstallDialog
      game={game}
      onClose={onClose}
      onUninstall={(choice) => {
        onClose();
        void actions.uninstall(game, choice);
      }}
    />
  ) : (
    <InstallDialog
      mode={kind}
      game={game}
      onClose={onClose}
      onInstall={(choice) => {
        onClose();
        void actions.install(game, choice);
      }}
    />
  );
}
