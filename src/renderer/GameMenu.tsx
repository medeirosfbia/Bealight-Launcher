import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameDialog } from './GameDialogs';
import { getStoreName, isSteam, type Game, type StorageInfo } from './types';
import { formatSize } from './format';
import type { GameActions } from './useGameActions';

export interface MenuTarget {
  game: Game;
  x: number;
  y: number;
}

export type OpenMenu = (game: Game, event: React.MouseEvent) => void;

interface Props {
  target: MenuTarget;
  connected: boolean | null;
  actions: GameActions;
  sizes: StorageInfo['sizes'];
  onOpen: (game: Game) => void;
  onFavorite: (game: Game) => void;
  onSkipSuggestion: (game: Game) => void;
  onCollections: (game: Game) => void;
  onDialog: (dialog: GameDialog) => void;
  onClose: () => void;
}

interface MenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}

function getPlayItems(game: Game, { connected, actions, sizes, onDialog }: Props): MenuItem[] {
  const installed = game.installed === 1;
  const size = sizes[game.id]?.disk;
  const install = size === undefined ? 'Instalar' : `Instalar, ocupa ${formatSize(size)}`;
  if (isSteam(game)) {
    return installed
      ? [{ label: 'Jogar', onSelect: () => void actions.openSteam(game, 'play') }]
      : [{ label: install, onSelect: () => void actions.openSteam(game, 'install') }];
  }
  if (game.is_dlc) {
    return [];
  }
  if (actions.action === 'install' && actions.target?.id === game.id) {
    return [{ label: 'Cancelar instalação', onSelect: actions.cancelInstall }];
  }
  if (actions.getRunState(game.id) !== null) {
    return [{ label: 'Encerrar jogo', onSelect: () => actions.stop(game.id) }];
  }
  return installed
    ? [
        {
          label: 'Jogar',
          disabled: !actions.canLaunch(game, connected),
          onSelect: () => void actions.launch(game),
        },
      ]
    : [
        {
          label: install,
          disabled: connected !== true || actions.action !== null,
          onSelect: () => onDialog({ kind: 'install', game }),
        },
      ];
}

function getManageItems(game: Game, { actions, onDialog }: Props): MenuItem[] {
  if (game.installed !== 1 || game.is_dlc || game.installed_by) {
    return [];
  }
  if (isSteam(game)) {
    return [
      {
        label: 'Desinstalar',
        danger: true,
        onSelect: () => void actions.openSteam(game, 'uninstall'),
      },
    ];
  }
  const disabled = actions.action !== null || actions.getRunState(game.id) !== null;
  return [
    ...(window.biblioteca?.usesWine
      ? [
          {
            label: 'Opções do Wine',
            disabled,
            onSelect: () => onDialog({ kind: 'settings', game }),
          },
        ]
      : []),
    {
      label: 'Desinstalar',
      disabled,
      danger: true,
      onSelect: () => onDialog({ kind: 'uninstall', game }),
    },
  ];
}

// Com mais de uma cópia em jogo, cada opção diz de qual loja é.
function forEachCopy(
  copies: Game[],
  props: Props,
  getItems: (game: Game, props: Props) => MenuItem[],
): MenuItem[] {
  return copies.flatMap((copy) =>
    getItems(copy, props).map((item) => ({
      ...item,
      label:
        copies.length > 1 ? `${item.label} (${getStoreName(copy.platform)})` : item.label,
    })),
  );
}

export function GameMenu(props: Props) {
  const { target, onClose } = props;
  const { game } = target;
  const copies = game.copies.map((copy) => ({ ...copy, copies: game.copies }));
  const installed = copies.filter((copy) => copy.installed === 1);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: target.x, top: target.y });

  // Perto das bordas, o menu abre para dentro da janela.
  useLayoutEffect(() => {
    const { width, height } = menu.current!.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(target.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(target.y, window.innerHeight - height - 8)),
    });
  }, [target]);

  useEffect(() => {
    const previousFocus = document.activeElement;
    menu.current?.focus({ preventScroll: true });
    const closeOutside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('pointerdown', closeOutside, true);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  const handleKey = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onClose();
      return;
    }
    const items = [
      ...menu.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
    ];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = {
      ArrowDown: (current + 1) % items.length,
      ArrowUp: current <= 0 ? items.length - 1 : current - 1,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      items[next].focus();
    }
  };

  const groups: MenuItem[][] = [
    forEachCopy(installed.length > 0 ? installed : copies, props, getPlayItems),
    [
      { label: 'Ver detalhes', onSelect: () => props.onOpen(game) },
      {
        label: game.favorite === 1 ? 'Remover dos favoritos' : 'Adicionar aos favoritos',
        onSelect: () => props.onFavorite(game),
      },
      ...(game.is_dlc
        ? []
        : [
            { label: 'Coleções…', onSelect: () => props.onCollections(game) },
            {
              label: game.skip_suggestion === 1 ? 'Voltar a sugerir' : 'Não sugerir mais',
              onSelect: () => props.onSkipSuggestion(game),
            },
          ]),
    ],
    forEachCopy(installed, props, getManageItems),
  ].filter((group) => group.length > 0);

  return (
    <div
      ref={menu}
      className="game-menu"
      role="menu"
      aria-label={`Opções de ${game.title}`}
      tabIndex={-1}
      style={position}
      onKeyDown={handleKey}
      onContextMenu={(event) => event.preventDefault()}
    >
      <p>{game.title}</p>
      {groups.map((group, index) => (
        <div key={index} role="group">
          {group.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={item.danger ? 'danger' : undefined}
              disabled={item.disabled}
              onClick={() => {
                onClose();
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
