# Biblioteca Unificada

Aplicação desktop Electron para reunir bibliotecas Steam e Epic/Heroic.

## Desenvolvimento

Na raiz deste projeto:

```bash
cd app
npm install
npm start
```

O banco SQLite é criado em `~/.config/biblioteca-unificada/biblioteca.db` no Linux.
Os arquivos JSON originais não são modificados pela aplicação.

## Testes

```bash
cd app
npm test
npm run typecheck
```

## Segurança

- O renderer não possui acesso direto ao Node.js.
- A comunicação ocorre por IPC com `contextIsolation`.
- Os canais disponíveis são expostos em uma API limitada pelo preload.
- Comandos não são recebidos como shell arbitrário.
- A sessão Epic é cifrada com `safeStorage`; o login exige backend seguro do
  sistema operacional. No Linux, o app recusa o backend `basic_text`.
- O `user.json` necessário ao Legendary existe somente em um diretório tmpfs
  privado durante operações; ele é removido ao concluir ou cancelar.

## Navegação da biblioteca

A barra lateral filtra a coleção por plataforma, tipo de acesso, instalação e
favoritos. A pesquisa e os filtros consultam SQLite por IPC; a biblioteca só
mostrará jogos depois que os catálogos forem importados.

## Investigação da integração Epic

- O [Heroic declara usar Legendary](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher)
  como backend para Epic; o [Legendary independente](https://github.com/derrod/legendary)
  oferece autenticação, listagem, instalação, atualização e inicialização de jogos.
- A documentação da Epic para launchers de terceiros descreve o uso de um
  exchange code fornecido pelo Epic Games Launcher ao jogo. Ela não documenta
  uma API pública geral para consultar e instalar a biblioteca pessoal de um
  launcher independente
  ([documentação](https://dev.epicgames.com/docs/epic-online-services/accounts-and-social/eos-epic-account-services/auth-interface/integrate-a-third-party-launcher-with-egs)).
- Legendary é GPL-3.0-or-later. O app baixa o binário oficial por usuário,
  valida o SHA-256 publicado na API de releases e o executa como backend
  independente do Heroic.
- Em Configurações, instale/verifique o Legendary, conecte a conta Epic pelo
  navegador e cole o código de autorização; depois, sincronize a biblioteca.
  Os jogos importados são gravados no SQLite e falhas de sincronização não
  removem dados previamente importados.
- A API da Epic usada pelo Legendary não é uma API pública geral documentada
  para bibliotecas; alterações do serviço podem interromper login ou sync. A
  sincronização atual lista jogos e estado de instalação; instalação e
  inicialização de jogos ainda não estão disponíveis na interface.
- O cache existente do Heroic pode ser uma fonte de importação pontual, mas
  não é uma dependência de execução.
- O app gerencia a instalação do binário estável oficial por usuário, valida o
  SHA-256 publicado na API de releases do GitHub e não altera o sistema. O
  botão “Instalar / verificar Legendary” em Configurações executa essa etapa.
