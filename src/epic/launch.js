const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { quoteArgument } = require('./fake-launcher');
const { installComponents, runSetupPrograms } = require('./game-fixes');

const OWNERSHIP_ARGUMENT = '-epicovt=';

function describeLaunchFailure(output) {
  if (/Game is out of date/.test(output)) {
    return 'Há uma atualização pendente para este jogo, e a Epic exige a versão mais recente.';
  }
  if (/appears to be deleted/.test(output)) {
    return 'A pasta do jogo não foi encontrada. Desinstale e instale o jogo novamente.';
  }
  if (/is not currently installed/.test(output)) {
    return 'O Legendary não encontrou a instalação deste jogo.';
  }
  if (/Login failed/.test(output)) {
    return 'A sessão Epic expirou. Desconecte e conecte a conta novamente em Contas.';
  }
  return 'Não foi possível iniciar o jogo Epic.';
}

function assertLaunchParameters(params) {
  const lists = ['launch_command', 'game_parameters', 'user_parameters', 'egl_parameters'];
  if (
    !params ||
    lists.some((key) => !Array.isArray(params[key])) ||
    !params.game_directory ||
    !params.game_executable ||
    !params.working_directory
  ) {
    throw new Error('O Legendary retornou parâmetros inválidos para iniciar o jogo.');
  }
  return params;
}

// Roda antes de o perfil temporário ser apagado. O comprovante de posse sai do
// perfil aqui para não ser copiado para o cache em disco.
async function readLaunch([serialized], profilePath) {
  let params;
  try {
    params = JSON.parse(serialized);
  } catch {
    throw new Error('O Legendary retornou uma resposta inválida para iniciar o jogo.');
  }
  assertLaunchParameters(params);
  const argument = params.egl_parameters.find((value) => value.startsWith(OWNERSHIP_ARGUMENT));
  if (!argument) {
    return { params, ownershipToken: null };
  }
  const tokenPath = path.resolve(argument.slice(OWNERSHIP_ARGUMENT.length));
  if (!tokenPath.startsWith(`${path.resolve(profilePath)}${path.sep}`)) {
    throw new Error('O comprovante de posse está fora do perfil do Legendary.');
  }
  const content = await readFile(tokenPath);
  await rm(tokenPath);
  return { params, ownershipToken: { name: path.basename(tokenPath), content } };
}

async function startGame(launch, env, runtimeDirectory, monitor, run, fakeLauncher) {
  const { params, ownershipToken } = launch;
  let eglParameters = params.egl_parameters;
  let tokenDirectory = null;
  const gameEnv = monitor.getEnvironment(run, {
    ...process.env,
    ...env,
    ...params.environment,
  });
  // Se o app fechar antes do jogo, a pasta fica até o fim da sessão do sistema: no Linux
  // ela está em RAM; no Windows, é apagada quando o app abrir de novo.
  const cleanup = async () => {
    if (tokenDirectory) {
      await rm(tokenDirectory, { recursive: true, force: true });
    }
  };

  try {
    if (ownershipToken) {
      tokenDirectory = await mkdtemp(path.join(runtimeDirectory, 'ownership-'));
      const tokenPath = path.join(tokenDirectory, ownershipToken.name);
      await writeFile(tokenPath, ownershipToken.content, { mode: 0o600, flag: 'wx' });
      eglParameters = eglParameters.map((value) =>
        value.startsWith(OWNERSHIP_ARGUMENT) ? `${OWNERSHIP_ARGUMENT}${tokenPath}` : value,
      );
      if (monitor.platform === 'linux') {
        // O contêiner do Proton não enxerga essa pasta sem autorização explícita.
        gameEnv.PRESSURE_VESSEL_FILESYSTEMS_RO = [
          gameEnv.PRESSURE_VESSEL_FILESYSTEMS_RO,
          tokenDirectory,
        ]
          .filter(Boolean)
          .join(':');
      }
    }

    const gameArguments = [
      ...params.game_parameters,
      ...params.user_parameters,
      ...eglParameters,
    ];
    const [command, ...args] = [
      ...params.launch_command,
      ...(fakeLauncher ? [fakeLauncher] : []),
      path.join(params.game_directory, params.game_executable),
      ...(fakeLauncher ? gameArguments.map(quoteArgument) : gameArguments),
    ];
    if (fakeLauncher) {
      // Sem isto, o umu liberaria ao contêiner a pasta do iniciador, e não a do jogo.
      gameEnv.STEAM_COMPAT_INSTALL_PATH = params.game_directory;
    }
    const logDescriptor = await monitor.openLog(run);
    const child = spawn(command, args, {
      cwd: params.working_directory,
      env: gameEnv,
      // O iniciador simulado imprime os argumentos do jogo, que incluem o código de
      // login da Epic; a saída dele não pode ir para o log.
      stdio: ['ignore', fakeLauncher ? 'ignore' : logDescriptor, logDescriptor],
      detached: true,
    });
    child.once('exit', () => {
      cleanup().catch((error) =>
        console.error('Não foi possível apagar o comprovante de posse.', error),
      );
    });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    child.unref();
    monitor.watch(run, child);
  } catch (error) {
    await cleanup();
    console.error('Não foi possível abrir o jogo.', error);
    // O Windows recusa assim um programa que exige permissão de administrador.
    const needsAdministrator = monitor.platform === 'win32' && error.code === 'EACCES';
    throw new Error(
      needsAdministrator
        ? 'O Windows não deixou abrir o jogo: ele pede permissão de administrador, que o Bealight não tem.'
        : 'Não foi possível abrir o jogo.',
      { cause: error },
    );
  }
}

async function prepareGame(monitor, run, env, installPath, fixes) {
  await installComponents(monitor, run, env, fixes.components ?? []);
  if (run.stopping) {
    return null;
  }
  await runSetupPrograms(monitor, run, env, installPath, fixes.setupPrograms ?? []);
  if (run.stopping || !fixes.getFakeLauncher) {
    return null;
  }
  try {
    return await fixes.getFakeLauncher();
  } catch (error) {
    console.error('Não foi possível obter o iniciador simulado da Epic.', error);
    monitor.warn(
      run,
      'Não foi possível baixar o EpicGamesLauncher.exe simulado, de que este jogo precisa. Verifique a conexão e tente novamente.',
    );
    return null;
  }
}

async function launchEpicGame(session, monitor, game, getCommand) {
  const run = monitor.begin(game);
  try {
    const { args, env, fixes = {} } = await getCommand();
    const fakeLauncher = await prepareGame(monitor, run, env, game.install_path, fixes);
    if (run.stopping) {
      monitor.abandon(run);
      return;
    }
    const launch = await session.runCommands([args], {
      readResult: readLaunch,
      describeFailure: describeLaunchFailure,
    });
    if (run.stopping) {
      monitor.abandon(run);
      return;
    }
    await startGame(
      launch,
      env,
      await session.getRuntimeDirectory(),
      monitor,
      run,
      fakeLauncher,
    );
  } catch (error) {
    monitor.abandon(run);
    throw error;
  }
}

module.exports = {
  describeLaunchFailure,
  launchEpicGame,
};
