const { existsSync } = require('node:fs');
const path = require('node:path');

// Nome do app antes de se chamar OneShelf. O Electron usa o nome para achar a pasta
// de dados e também a chave que cifra a credencial da Epic no chaveiro do sistema.
const PREVIOUS_NAME = 'Biblioteca Unificada';

// Quem já usava o app continua com a mesma pasta e a mesma chave; mover só a pasta
// faria a pessoa perder o login. Precisa rodar antes de o Electron ficar pronto.
function keepExistingProfile(app) {
  const previous = path.join(app.getPath('appData'), PREVIOUS_NAME);
  if (existsSync(path.join(previous, 'biblioteca.db'))) {
    app.setName(PREVIOUS_NAME);
    app.setPath('userData', previous);
  }
}

module.exports = { keepExistingProfile };
