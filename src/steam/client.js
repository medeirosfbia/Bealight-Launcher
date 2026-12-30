const { findCommand, startDetached } = require('../external-launcher');

// O Bazzite prepara a Steam com um comando próprio, que tem preferência sobre o comum.
const COMMANDS = ['bazzite-steam', 'steam'];

// Com a Steam fechada, abrir o endereço pelo sistema mostraria a loja por cima do jogo.
// Com "-silent" ela inicia na bandeja; se já estiver aberta, só recebe o pedido.
// Devolve false quando não há um comando da Steam para usar.
async function openSteamInBackground(url, { platform = process.platform, env = process.env } = {}) {
  const command = platform === 'linux' ? await findCommand(COMMANDS, env.PATH) : null;
  if (!command) {
    return false;
  }
  await startDetached(command, ['-silent', url], env);
  return true;
}

module.exports = { openSteamInBackground };
