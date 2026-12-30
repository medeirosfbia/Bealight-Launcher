import type { GameSize } from './types';

export function formatSize(bytes: number): string {
  const gib = bytes / 1024 ** 3;
  // Perto de 1 GiB, “1.023 MiB” só atrapalha.
  const large = gib >= 0.95;
  const [value, unit] = large ? [gib, 'GiB'] : [bytes / 1024 ** 2, 'MiB'];
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: large ? 1 : 0 })} ${unit}`;
}

// O que o jogo ocupa ou, se não estiver instalado, o que vai ocupar.
export function describeSize(installed: boolean, size: GameSize | undefined): string | null {
  const bytes = installed ? size?.installed : size?.disk;
  return bytes === undefined ? null : formatSize(bytes);
}

export function getSizeFacts(
  installed: boolean,
  size: GameSize | undefined,
  freeSpace: number | null,
): Array<[string, string | null]> {
  if (installed) {
    return [
      ['Ocupa', describeSize(true, size) ?? 'Não foi possível medir'],
      ['Proton e cache', size?.extra ? formatSize(size.extra) : null],
    ];
  }
  return [
    ['Download', size?.download === undefined ? 'Não informado' : formatSize(size.download)],
    ['Espaço necessário', describeSize(false, size) ?? 'Não informado'],
    ['Livre no disco', freeSpace === null ? null : formatSize(freeSpace)],
  ];
}

export function formatPlaytime(minutes: number | null): string | null {
  if (minutes === null) {
    return null;
  }
  if (minutes === 0) {
    return 'Nunca jogado';
  }
  return minutes < 60
    ? `${minutes} min`
    : `${(minutes / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
}
