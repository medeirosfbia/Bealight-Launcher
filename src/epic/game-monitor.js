const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { mkdir, open, rm } = require('node:fs/promises');
const path = require('node:path');
const {
  findProcessesByEnv,
  findProcessesIn,
  killWindowsProcesses,
} = require('./processes');

const RUN_VARIABLE = 'BEALIGHT_GAME_RUN';
const POLL_MS = 250;
const STARTUP_MS = 90000;
const EARLY_EXIT_MS = 25000;
const KILL_DELAY_MS = 4000;
const WINDOWS_POLL_MS = 3000;
const MAX_READ = 256 * 1024;
// Programas que só abrem janelas de falha: o depurador do Wine e o relator da Unity.
const HIDDEN_PROGRAMS = ['winedbg.exe', 'UnityCrashHandler64.exe', 'UnityCrashHandler32.exe'];
// Jogos em Unity 6 chamam esta função ao sair. O Wine ainda não a tem, e o jogo quebra
// quando já estava fechando.
const EXIT_CRASH = /unimplemented function UIAutomationCore\.DLL\.UiaDisconnectAllProviders/i;
const ERROR_WORDS =
  /\b(?:error|errors|fail(?:ed|ure)?|fatal|crash(?:ed)?|unable|cannot|could not|can't|couldn't|missing|exception|erro|falha|falhou)\b|não foi possível/i;

// O Wine registra o texto de cada caixa de mensagem com escapes no estilo do C.
function parseMessageBoxes(log) {
  return [...log.matchAll(/trace:msgbox:MSGBOX_OnInit L"((?:[^"\\]|\\.)*)"/g)].map((match) =>
    match[1]
      .replace(/\\(?:x?([0-9a-f]{4})|(.))/gi, (_escape, code, character) => {
        if (code) {
          return String.fromCharCode(Number.parseInt(code, 16));
        }
        return { n: '\n', r: '', t: ' ' }[character] ?? character;
      })
      .trim(),
  );
}

// Acompanha os jogos abertos. Emite "change" com o estado de cada um:
// starting, running, ended ou failed.
class GameMonitor extends EventEmitter {
  constructor(userDataPath, platform = process.platform) {
    super();
    this.platform = platform;
    this.logDirectory = path.join(userDataPath, 'epic', 'logs');
    this.runs = new Map();
  }

  getLogPath(gameId) {
    return path.join(this.logDirectory, `${gameId}.log`);
  }

  isRunning(gameId) {
    return this.runs.has(gameId);
  }

  list() {
    return [...this.runs.values()].map((run) => this.describe(run));
  }

  describe({ game, state, message, step }) {
    return { gameId: game.id, title: game.title, state, message, step };
  }

  update(run, state, message = null) {
    run.state = state;
    run.message = message;
    this.emit('change', this.describe(run));
  }

  setStep(run, step) {
    run.step = step;
    this.update(run, run.state);
  }

  warn(run, warning) {
    run.warning = warning;
    this.update(run, run.state, warning);
  }

  // Reserva o jogo antes da consulta ao Legendary, para não abrir duas vezes.
  begin(game) {
    if (this.runs.has(game.id)) {
      throw new Error('Este jogo já está aberto.');
    }
    const run = {
      game,
      id: randomUUID(),
      state: 'starting',
      message: null,
      step: null,
      warning: null,
      failure: null,
      stopping: false,
      closedByPlayer: false,
      child: null,
      log: null,
      offset: 0,
      timer: null,
      startedAt: Date.now(),
    };
    this.runs.set(game.id, run);
    this.update(run, 'starting');
    return run;
  }

  abandon(run) {
    run.log?.close().catch((error) =>
      console.error('Não foi possível fechar o log do jogo.', error),
    );
    if (this.runs.get(run.game.id) === run) {
      this.runs.delete(run.game.id);
      this.emit('change', { ...this.describe(run), state: 'ended', message: null });
    }
  }

  getEnvironment(run, env) {
    if (this.platform !== 'linux') {
      return env;
    }
    return {
      ...env,
      [RUN_VARIABLE]: run.id,
      // O Proton GE abre uma janela do zenity a cada jogo. Sem um backend válido do
      // GTK ela não aparece; jogos de Windows não usam GTK, e o app já mostra que o
      // jogo está abrindo.
      GDK_BACKEND: 'none',
      // Só o texto das caixas de mensagem; o resto do log do Wine fica desligado.
      WINEDEBUG: '-all,+msgbox',
      // Um jogo que trava simplesmente fecha, e o app mostra o que houve.
      WINEDLLOVERRIDES: [
        env.WINEDLLOVERRIDES,
        ...HIDDEN_PROGRAMS.map((program) => `${program}=d`),
      ]
        .filter(Boolean)
        .join(';'),
    };
  }

  // O log é um arquivo, e não um pipe, para o jogo seguir normalmente se o app fechar.
  async openLog(run) {
    if (run.log) {
      return run.log.fd;
    }
    await mkdir(this.logDirectory, { recursive: true, mode: 0o700 });
    const logPath = this.getLogPath(run.game.id);
    await rm(logPath, { force: true });
    run.log = await open(logPath, 'a+', 0o600);
    return run.log.fd;
  }

  watch(run, child) {
    run.child = child;
    run.startedAt = Date.now();
    const poll = async () => {
      try {
        await this.readLog(run);
      } catch (error) {
        console.error('Não foi possível acompanhar o log do jogo.', error);
      }
      if (this.runs.get(run.game.id) === run && !run.exited) {
        run.timer = setTimeout(poll, POLL_MS);
      }
    };
    run.timer = setTimeout(poll, POLL_MS);
    if (this.platform === 'win32') {
      this.update(run, 'running');
    }
    child.once('exit', (code) => {
      run.exited = true;
      clearTimeout(run.timer);
      void this.waitForGame(run)
        .then(() => this.finish(run, code)).catch((error) =>
        console.error('Não foi possível concluir o acompanhamento do jogo.', error),
      );
    });
    if (run.stopping) {
      void this.terminate(run);
    }
  }

  // Muitos jogos de Windows abrem por um iniciador, que fecha e deixa o jogo rodando.
  async waitForGame(run) {
    if (this.platform !== 'win32' || !run.game.install_path) {
      return;
    }
    try {
      while ((await findProcessesIn(run.game.install_path)).length > 0) {
        await new Promise((resolve) => setTimeout(resolve, WINDOWS_POLL_MS));
      }
    } catch (error) {
      console.error('Não foi possível acompanhar os processos do jogo.', error);
    }
  }

  async readLog(run) {
    if (run.reading) {
      await run.reading;
    }
    run.reading = this.readNewLines(run).finally(() => {
      run.reading = null;
    });
    await run.reading;
  }

  async readNewLines(run) {
    const { size } = await run.log.stat();
    // Se o jogo escrever demais, vale o trecho mais recente.
    run.offset = Math.max(run.offset, size - MAX_READ);
    const buffer = Buffer.alloc(size - run.offset);
    const { bytesRead } = await run.log.read(buffer, 0, buffer.length, run.offset);
    const end = buffer.subarray(0, bytesRead).lastIndexOf(0x0a) + 1;
    run.offset += end;
    const text = buffer.subarray(0, end).toString('utf8');
    const elapsed = Date.now() - run.startedAt;

    if (run.state === 'starting' && (/^Proton: /m.test(text) || elapsed > 30000)) {
      this.update(run, 'running');
    }
    run.closedByPlayer ||= EXIT_CRASH.test(text);
    for (const message of parseMessageBoxes(text)) {
      if (!message || run.stopping || run.failure) {
        continue;
      }
      if (elapsed < STARTUP_MS && ERROR_WORDS.test(message)) {
        run.failure = message;
        void this.terminate(run);
      } else {
        this.update(run, 'running', message);
      }
    }
  }

  async stop(gameId) {
    const run = this.runs.get(gameId);
    if (!run || run.stopping) {
      return;
    }
    run.stopping = true;
    if (run.child) {
      await this.terminate(run);
    }
  }

  async terminateOnWindows(run) {
    const find = async () => {
      const pids = run.game.install_path ? await findProcessesIn(run.game.install_path) : [];
      return run.exited ? pids : [...new Set([run.child.pid, ...pids])];
    };
    try {
      await killWindowsProcesses(await find(), { force: false });
      await new Promise((resolve) => setTimeout(resolve, KILL_DELAY_MS));
      await killWindowsProcesses(await find(), { force: true });
    } catch (error) {
      console.error('Não foi possível encerrar o jogo.', error);
    }
  }

  async terminate(run) {
    if (this.platform === 'win32') {
      await this.terminateOnWindows(run);
      return;
    }
    const signal = async (name) => {
      const pids = await findProcessesByEnv(RUN_VARIABLE, (value) => value === run.id);
      for (const pid of pids) {
        try {
          process.kill(pid, name);
        } catch (error) {
          if (error.code !== 'ESRCH') {
            throw error;
          }
        }
      }
      return pids.length;
    };
    try {
      await signal('SIGTERM');
      const deadline = Date.now() + KILL_DELAY_MS;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        if (
          (await findProcessesByEnv(RUN_VARIABLE, (value) => value === run.id)).length === 0
        ) {
          return;
        }
      }
      await signal('SIGKILL');
    } catch (error) {
      console.error('Não foi possível encerrar o jogo.', error);
    }
  }

  getEarlyExitTip() {
    return this.platform === 'linux'
      ? 'Se não foi você, tente outra versão do Proton em “Opções do Wine”.'
      : null;
  }

  async finish(run, code) {
    const duration = Date.now() - run.startedAt;
    try {
      await this.readLog(run);
    } finally {
      await run.log.close();
      this.runs.delete(run.game.id);
      if (run.failure) {
        this.update(
          run,
          'failed',
          [`O jogo mostrou um erro e foi encerrado: “${run.failure}”`, run.warning]
            .filter(Boolean)
            .join('\n'),
        );
      } else if (
        !run.stopping &&
        !run.closedByPlayer &&
        duration < (code === 0 ? EARLY_EXIT_MS : STARTUP_MS)
      ) {
        this.update(
          run,
          'failed',
          run.warning
            ? `O jogo fechou logo depois de abrir. ${run.warning}`
            : ['O jogo fechou logo depois de abrir.', this.getEarlyExitTip()]
                .filter(Boolean)
                .join(' '),
        );
      } else {
        this.update(run, 'ended');
      }
    }
  }
}

module.exports = {
  GameMonitor,
  parseMessageBoxes,
};
