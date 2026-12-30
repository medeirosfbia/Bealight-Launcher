const { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { copyFiles, createFilter, listFiles, readSnapshot, replaceFiles } = require('./save-files');

const BACKUPS_KEPT = 10;
const BACKUP_NAME = /^\d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}(?:-\d+)? (?:computador|nuvem)$/;
const CLOSE_WAIT_MS = 30000;
const CONFIRM_DELAY_MS = 2000;
const INCOMPLETE_DOWNLOAD =
  /Download failed|may be incomplete|is missing, file may be corrupted|Manifest is empty|No chunks were available/i;

function isInside(parent, target) {
  const relative = path.relative(parent, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// O que fazer com os saves daqui (local) e da nuvem (remote), sabendo como os dois estavam na
// última sincronização (record). Só há troca automática quando um dos lados não mudou.
function chooseAction({ record, local, remote }) {
  if (!local) {
    return remote ? 'download' : 'empty';
  }
  if (!remote) {
    return 'upload';
  }
  if (!record?.fingerprint) {
    return 'compare';
  }
  const localChanged = local.fingerprint !== record.fingerprint;
  const remoteChanged = remote !== record.remote_date;
  if (localChanged && remoteChanged) {
    return 'compare';
  }
  if (localChanged) {
    return 'upload';
  }
  return remoteChanged ? 'download' : 'synced';
}

function parseCloudDate(log) {
  const [, day, time] = /Cloud save date: (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec(log) ?? [];
  if (day) {
    return `${day}T${time}.000Z`;
  }
  if (/No cloud or local savegame found/.test(log)) {
    return null;
  }
  throw new Error('Não foi possível entender a resposta da Epic sobre os saves.');
}

// Mantém os saves dos jogos abertos por este app iguais aos da nuvem da Epic. O Legendary
// envia e baixa; quem decide a direção é o app.
class CloudSaves {
  constructor({ database, session, userDataPath, home, getPrefix, isGameOpen, onChange }) {
    this.database = database;
    this.session = session;
    this.home = home;
    this.backupDirectory = path.join(userDataPath, 'epic', 'save-backups');
    this.stagingDirectory = path.join(userDataPath, 'epic', 'save-staging');
    this.getPrefix = getPrefix;
    this.isGameOpen = isGameOpen;
    this.onChange = onChange ?? (() => {});
    this.busy = new Set();
    this.queue = Promise.resolve();
    this.closing = false;
  }

  getRecord(gameId) {
    return this.database.prepare('SELECT * FROM epic_saves WHERE game_id = ?').get(gameId);
  }

  saveRecord(gameId, change) {
    const columns = Object.keys(change);
    this.database
      .prepare(
        `INSERT INTO epic_saves (game_id, ${columns.join(', ')})
         VALUES (@game_id, ${columns.map((column) => `@${column}`).join(', ')})
         ON CONFLICT (game_id) DO UPDATE SET
           ${columns.map((column) => `${column} = excluded.${column}`).join(', ')}`,
      )
      .run({ game_id: gameId, ...change });
  }

  async readSupport(game) {
    if (path.basename(game.external_id) !== game.external_id) {
      throw new Error('O identificador deste jogo Epic é inválido.');
    }
    let attributes;
    try {
      attributes = JSON.parse(
        await readFile(
          path.join(this.session.cacheDirectory, 'metadata', `${game.external_id}.json`),
          'utf8',
        ),
      ).metadata?.customAttributes;
    } catch (error) {
      if (error.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
    if (!attributes?.CloudSaveFolder?.value) {
      return null;
    }
    const getList = (name) => attributes[name]?.value?.split(',') ?? null;
    const include = getList('CloudIncludeList');
    return {
      hasIncludeList: include !== null,
      filter: createFilter({ include, exclude: getList('CloudExcludeList') }),
    };
  }

  // Situação guardada no computador, sem consultar a Epic.
  async getStatus(game) {
    const support = await this.readSupport(game);
    if (!support || !game.installed || game.installed_by) {
      return { supported: false };
    }
    const record = this.getRecord(game.id);
    const local = record?.save_path && (await readSnapshot(record.save_path, support.filter));
    return {
      supported: true,
      auto: record?.auto !== 0,
      busy: this.busy.has(game.id),
      syncedAt: record?.synced_at ?? null,
      pending: Boolean(local) && local.fingerprint !== record.fingerprint,
      error: record?.error ?? null,
      hasBackups: (await this.listBackups(game)).length > 0,
    };
  }

  setAuto(gameId, auto) {
    if (typeof auto !== 'boolean') {
      throw new TypeError('Escolha inválida.');
    }
    this.saveRecord(gameId, { auto: auto ? 1 : 0 });
  }

  // Outro prefixo do Wine é outra pasta de saves.
  forgetFolder(gameId) {
    this.database.prepare('UPDATE epic_saves SET save_path = NULL WHERE game_id = ?').run(gameId);
  }

  // Os saves de outra conta não têm relação com os da anterior.
  forgetAccount() {
    this.database
      .prepare(
        `UPDATE epic_saves
         SET save_path = NULL, fingerprint = NULL, remote_date = NULL, synced_at = NULL, error = NULL`,
      )
      .run();
  }

  // Uma sincronização por vez. "choice" responde a um conflito que a pessoa já viu.
  sync(game, options = {}) {
    const operation = this.queue.then(async () => {
      if (this.closing) {
        throw new Error('O aplicativo está fechando.');
      }
      this.busy.add(game.id);
      this.onChange(game.id);
      try {
        const result = await this.synchronize(game, options);
        if (result.state !== 'unsupported' && result.state !== 'not-ready') {
          this.saveRecord(game.id, {
            error:
              result.state === 'conflict'
                ? 'Os saves mudaram neste computador e na nuvem. Escolha quais manter.'
                : null,
          });
        }
        return result;
      } catch (error) {
        this.saveRecord(game.id, { error: error.message });
        throw error;
      } finally {
        this.busy.delete(game.id);
        this.onChange(game.id);
      }
    });
    this.queue = operation.catch(() => {});
    return operation;
  }

  async synchronize(game, { choice = null, waitClosed = false }) {
    const support = await this.readSupport(game);
    if (!support || !game.installed || game.installed_by) {
      return { state: 'unsupported' };
    }
    const prefix = await this.getPrefix(game);
    if (prefix !== null && !(await this.isPrefixReady(prefix))) {
      return { state: 'not-ready' };
    }
    await this.assertClosed(game, prefix, waitClosed);

    await mkdir(this.stagingDirectory, { recursive: true });
    const staging = await mkdtemp(path.join(this.stagingDirectory, 'saves-'));
    try {
      const context = { game, support, prefix, staging };
      const { directory, remote } = await this.inspect(context);
      const record = this.getRecord(game.id);
      const local = await readSnapshot(directory, support.filter);
      Object.assign(context, { directory, local });

      let action = chooseAction({ record, local, remote });
      if (action === 'compare') {
        const cloud = await this.download(context, 'cloud');
        if (cloud.snapshot.fingerprint === local.fingerprint) {
          this.remember(context, local, cloud.remote);
          return { state: 'synced' };
        }
        // A escolha só vale para os saves que a pessoa viu.
        const answers = choice?.local === local.fingerprint && choice?.remote === cloud.remote;
        if (!answers || !['local', 'cloud'].includes(choice.keep)) {
          return {
            state: 'conflict',
            local: { id: local.fingerprint, date: local.modifiedAt },
            remote: { id: cloud.remote, date: cloud.remote },
          };
        }
        if (choice.keep === 'local') {
          await this.backUp(game, cloud.directory, cloud.snapshot.names, 'nuvem');
          action = 'upload';
        } else {
          return await this.useCloud(context, cloud);
        }
      }
      if (action === 'upload') {
        return await this.upload(context);
      }
      if (action === 'download') {
        return await this.useCloud(context, await this.download(context, 'cloud'));
      }
      if (action === 'synced') {
        this.remember(context, local, remote);
      }
      return { state: action };
    } finally {
      await rm(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }

  async isPrefixReady(prefix) {
    return access(path.join(prefix, 'user.reg')).then(
      () => true,
      () => false,
    );
  }

  // Ao sair do jogo, o Wine ainda leva alguns segundos para fechar.
  async assertClosed(game, prefix, waitClosed) {
    const deadline = Date.now() + (waitClosed ? CLOSE_WAIT_MS : 0);
    while (await this.isGameOpen(game, prefix)) {
      if (Date.now() >= deadline) {
        throw new Error('Feche o jogo antes de sincronizar os saves.');
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  runLegendary({ game, prefix }, commands, readResult, onStep = () => {}) {
    // O Legendary guarda a última pasta usada; aqui ela precisa ser calculada toda vez.
    const readEntry = async (profile, clear) => {
      const file = path.join(profile, 'installed.json');
      const installed = JSON.parse(await readFile(file, 'utf8'));
      const entry = installed[game.external_id];
      if (!entry) {
        throw new Error('O Legendary não encontrou a instalação deste jogo.');
      }
      const savePath = entry.save_path;
      if (clear) {
        entry.save_path = null;
        await writeFile(file, JSON.stringify(installed, null, 2));
      }
      return savePath;
    };
    return this.session.runCommands(
      commands.map((args) => ['sync-saves', game.external_id, ...args]),
      {
        env: prefix === null ? {} : { WINEPREFIX: prefix },
        onStep: async (profile, completed) => {
          onStep(completed, await readEntry(profile, completed === 0));
        },
        readResult: async (_stdout, profile, logs) => {
          await readEntry(profile, true);
          return readResult(logs);
        },
        describeFailure: (log) =>
          /Login failed/i.test(log)
            ? 'Não foi possível entrar na Epic para sincronizar os saves.'
            : 'O Legendary não conseguiu sincronizar os saves.',
      },
    );
  }

  // Descobre a pasta dos saves e a data dos que estão na nuvem, sem alterar nada. Comparar
  // com uma pasta vazia faz o Legendary sempre informar a data da nuvem.
  async inspect(context) {
    const empty = path.join(context.staging, 'empty');
    await mkdir(empty);
    let directory = null;
    const remote = await this.runLegendary(
      context,
      [
        ['--accept-path', '--skip-upload', '--skip-download'],
        ['--save-path', empty, '--skip-upload', '--skip-download', '--yes'],
      ],
      (logs) => parseCloudDate(logs[1]),
      (completed, savePath) => {
        if (completed === 1) {
          directory = savePath;
        }
      },
    );
    this.assertSaveDirectory(context, directory);
    return { directory, remote };
  }

  assertSaveDirectory({ game, support, prefix }, directory) {
    if (typeof directory !== 'string' || !path.isAbsolute(directory) || /[{}%]/.test(directory)) {
      throw new Error('A Epic não informa uma pasta de saves válida para este jogo.');
    }
    const parents = [this.home, prefix && path.join(prefix, 'drive_c', 'users')].filter(Boolean);
    const holdsInstall = game.install_path && isInside(directory, game.install_path);
    const isBroad = holdsInstall || path.dirname(directory) === this.home;
    if (
      parents.some((parent) => isInside(directory, parent)) ||
      (isBroad && !support.hasIncludeList)
    ) {
      throw new Error('A pasta de saves informada pela Epic inclui outros arquivos.');
    }
  }

  async download(context, name) {
    const directory = path.join(context.staging, name);
    await mkdir(directory);
    const remote = await this.runLegendary(
      context,
      [['--save-path', directory, '--skip-upload', '--force-download', '--yes']],
      ([log]) => {
        if (INCOMPLETE_DOWNLOAD.test(log)) {
          throw new Error('Os saves da nuvem não vieram completos. Nada foi alterado aqui.');
        }
        return parseCloudDate(log);
      },
    );
    const snapshot = await readSnapshot(directory, context.support.filter);
    if (!snapshot || remote === null) {
      throw new Error('A nuvem não devolveu nenhum save. Nada foi alterado aqui.');
    }
    return { directory, remote, snapshot };
  }

  async useCloud(context, cloud) {
    const { game, support, prefix, directory, local } = context;
    await this.assertClosed(game, prefix, false);
    const backup = local && (await this.backUp(game, directory, local.names, 'computador'));
    await replaceFiles(
      directory,
      local?.names ?? [],
      cloud.directory,
      cloud.snapshot.names,
      backup,
    );
    const current = await readSnapshot(directory, support.filter);
    if (current?.fingerprint !== cloud.snapshot.fingerprint) {
      throw new Error('Os saves baixados não conferem com os da nuvem.');
    }
    this.remember(context, current, cloud.remote);
    return { state: 'downloaded' };
  }

  // O Legendary não diz se cada arquivo chegou. Baixar de volta e comparar confirma o envio.
  async upload(context) {
    const { directory, local } = context;
    await this.runLegendary(
      context,
      [['--save-path', directory, '--skip-download', '--force-upload', '--yes']],
      ([log]) => {
        if (!/Finished uploading savegame/i.test(log)) {
          throw new Error('A Epic não recebeu os saves.');
        }
      },
    );
    let failure = null;
    for (const attempt of [1, 2]) {
      try {
        const cloud = await this.download(context, `confirm-${attempt}`);
        if (cloud.snapshot.fingerprint === local.fingerprint) {
          this.remember(context, local, cloud.remote);
          return { state: 'uploaded' };
        }
      } catch (error) {
        failure = error;
      }
      if (attempt === 1) {
        await new Promise((resolve) => setTimeout(resolve, CONFIRM_DELAY_MS));
      }
    }
    throw new Error('Os saves foram enviados, mas a cópia na nuvem não confere com a daqui.', {
      cause: failure,
    });
  }

  remember({ game, directory }, snapshot, remote) {
    this.saveRecord(game.id, {
      save_path: directory,
      fingerprint: snapshot.fingerprint,
      remote_date: remote,
      synced_at: new Date().toISOString(),
    });
  }

  getBackupPath(game) {
    return path.join(this.backupDirectory, game.external_id);
  }

  async listBackups(game) {
    const names = await readdir(this.getBackupPath(game)).catch(() => []);
    return names.filter((name) => BACKUP_NAME.test(name)).sort();
  }

  async backUp(game, directory, names, origin) {
    const existing = await this.listBackups(game);
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString();
    const date = local.slice(0, 19).replace('T', ' ').replace(/:/g, '-');
    let name = `${date} ${origin}`;
    for (let copy = 2; existing.includes(name); copy += 1) {
      name = `${date}-${copy} ${origin}`;
    }
    const target = path.join(this.getBackupPath(game), name);
    await copyFiles(directory, target, names);
    if ((await listFiles(target)).length !== names.length) {
      throw new Error('Não foi possível guardar uma cópia dos saves. Nada foi alterado.');
    }
    for (const old of [...existing, name].sort().slice(0, -BACKUPS_KEPT)) {
      await rm(path.join(this.getBackupPath(game), old), { recursive: true, force: true });
    }
    return target;
  }

  // Espera a sincronização em andamento e recusa as próximas.
  async close() {
    this.closing = true;
    await this.queue;
  }
}

module.exports = { CloudSaves, chooseAction, parseCloudDate };
