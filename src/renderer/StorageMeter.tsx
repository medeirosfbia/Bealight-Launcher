import type { Disk } from './types';

const LOW_SPACE = 0.1;

// Decorativo: os números aparecem sempre em texto ao lado.
export function StorageMeter({ disk }: { disk: Disk }) {
  const others = Math.max(0, disk.total - disk.free - disk.games);
  const width = (bytes: number) => ({ width: `${(bytes / disk.total) * 100}%` });
  return (
    <span
      className={disk.free / disk.total < LOW_SPACE ? 'storage-meter low' : 'storage-meter'}
      aria-hidden="true"
    >
      <i className="games" style={width(disk.games)} />
      <i className="others" style={width(others)} />
    </span>
  );
}
