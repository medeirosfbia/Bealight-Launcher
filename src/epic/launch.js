const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { installComponents } = require('./game-fixes');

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
    return 'A sessão Epic expirou. Desconecte e conecte a conta novamente em Configurações.';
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

async function startGame({ params, ownershipToken }, env, runtimeDirectory, monitor, run) {
  let eglParameters = params.egl_parameters;
  let tokenDirectory = null;
  const gameEnv = monitor.getEnvironment(run, {
    ...process.env,
    ...env,
    ...params.environment,
  });
  // Se o app fechar antes do jogo, a pasta fica até o fim da sessão do sistema:
  // ela está em RAM e só pode ser lida pelo próprio usuário.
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
      // O contêiner do Proton não enxerga essa pasta sem autorização explícita.
      gameEnv.PRESSURE_VESSEL_FILESYSTEMS_RO = [
        gameEnv.PRESSURE_VESSEL_FILESYSTEMS_RO,
        tokenDirectory,
      ]
        .filter(Boolean)
        .join(':');
    }

    const [command, ...args] = [
      ...params.launch_command,
      path.join(params.game_directory, params.game_executable),
      ...params.game_parameters,
      ...params.user_parameters,
      ...eglParameters,
    ];
    const logDescriptor = await monitor.openLog(run);
    const child = spawn(command, args, {
      cwd: params.working_directory,
      env: gameEnv,
      stdio: ['ignore', logDescriptor, logDescriptor],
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
    throw new Error('Não foi possível abrir o jogo.', { cause: error });
  }
}

async function launchEpicGame(session, monitor, game, getCommand) {
  const run = monitor.begin(game);
  try {
    const { args, env, components = [] } = await getCommand();
    await installComponents(monitor, run, env, components);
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
    await startGame(launch, env, await session.getRuntimeDirectory(), monitor, run);
  } catch (error) {
    monitor.abandon(run);
    throw error;
  }
}

module.exports = {
  describeLaunchFailure,
  launchEpicGame,
};
