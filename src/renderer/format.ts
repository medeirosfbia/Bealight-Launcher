export function formatSize(bytes: number): string {
  const gib = bytes / 1024 ** 3;
  const [value, unit] = gib >= 1 ? [gib, 'GiB'] : [bytes / 1024 ** 2, 'MiB'];
  return `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unit}`;
}
