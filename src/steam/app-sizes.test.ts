import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { getAppSize, readAppSizes } = require('./app-sizes.js');

let home: string;
let directory: string;

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'bealight-sizes-'));
  directory = path.join(home, '.local/share/Steam/appcache/appinfo');
  mkdirSync(directory, { recursive: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(home, { recursive: true, force: true });
});

function u32(value: number) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
}

// Monta um arquivo no mesmo formato do cliente da Steam.
function encodeAppInfo(apps: Record<string, object>) {
  const names: string[] = [];
  const nameIndex = (name: string) => {
    if (!names.includes(name)) {
      names.push(name);
    }
    return u32(names.indexOf(name));
  };
  const encode = (object: object): Buffer =>
    Buffer.concat([
      ...Object.entries(object).map(([name, value]) => {
        if (typeof value === 'object') {
          return Buffer.concat([Buffer.from([0]), nameIndex(name), encode(value)]);
        }
        return typeof value === 'number'
          ? Buffer.concat([Buffer.from([2]), nameIndex(name), u32(value)])
          : Buffer.concat([Buffer.from([1]), nameIndex(name), Buffer.from(`${value}\0`)]);
      }),
      Buffer.from([8]),
    ]);
  let offset = 0;
  const entries: Buffer[] = [];
  const data = Object.entries(apps).map(([id, app]) => {
    const content = Buffer.concat([Buffer.alloc(20), encode({ appinfo: app })]);
    const entry = Buffer.alloc(80);
    entry.writeUInt32LE(Number(id), 0);
    entry.writeUInt32LE(offset, 4);
    entry.writeUInt32LE(content.length, 8);
    entries.push(entry);
    offset += content.length;
    return content;
  });
  const table = Buffer.from(`${names.join('\0')}\0`);
  const header = Buffer.alloc(44);
  [0x0756442a, 1, 0, 256, entries.length, entries.length * 80, names.length, table.length].forEach(
    (value, index) => header.writeUInt32LE(value, index * 4),
  );
  return Buffer.concat([header, ...entries, table, ...data]);
}

const depot = (size: number, config = {}, extra = {}) => ({
  config,
  manifests: { public: { size: String(size), download: size / 2 } },
  ...extra,
});

it('lê do cliente da Steam só os jogos pedidos', async () => {
  writeFileSync(
    path.join(directory, 'appinfo_00.vdf'),
    encodeAppInfo({ 10: { depots: { 11: depot(100) } }, 20: { depots: { 21: depot(300) } } }),
  );

  expect([...(await readAppSizes(home, ['20'], 'linux'))]).toEqual([
    ['20', { download: 150, disk: 300 }],
  ]);
});

it('soma a versão de Windows em um idioma, sem DLC nem componentes compartilhados', () => {
  const depots = {
    1: depot(100),
    2: depot(10, { oslist: 'windows', osarch: 64 }),
    3: depot(7, { oslist: 'windows', osarch: 32 }),
    4: depot(1000, { oslist: 'linux' }),
    5: depot(4, { language: 'brazilian' }),
    6: depot(6, { language: 'english' }),
    7: depot(5000, {}, { dlcappid: 9 }),
    8: depot(5000, {}, { sharedinstall: 1 }),
    branches: { public: { buildid: 1 } },
  };

  expect(getAppSize({ depots })).toEqual({ download: 57, disk: 114 });
  expect(getAppSize({ depots: { 1: depot(8, { oslist: 'linux' }) } })?.disk).toBe(8);
  expect(getAppSize({})).toBeNull();
});

it('ignora um arquivo em formato desconhecido e continua com os outros', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  writeFileSync(path.join(directory, 'appinfo_00.vdf'), Buffer.alloc(100));
  writeFileSync(
    path.join(directory, 'appinfo_01.vdf'),
    encodeAppInfo({ 10: { depots: { 11: depot(100) } } }),
  );

  expect((await readAppSizes(home, ['10'], 'linux')).get('10')?.disk).toBe(100);
  expect(log).toHaveBeenCalledOnce();
  expect((await readAppSizes(path.join(home, 'nada'), ['10'], 'linux')).size).toBe(0);
});
