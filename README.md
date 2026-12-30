# Biblioteca Unificada

Aplicação desktop Electron para reunir bibliotecas Steam e Epic/Heroic.

## Desenvolvimento

Na raiz deste projeto:

```bash
npm install
npm start
```

O banco SQLite é criado em `~/.config/biblioteca-unificada/biblioteca.db` no Linux.
Os arquivos JSON originais não são modificados pela aplicação.

## Testes

```bash
npm test
npm run typecheck
```

## Segurança

- O renderer não possui acesso direto ao Node.js.
- A comunicação ocorre por IPC com `contextIsolation`.
- Os canais disponíveis são expostos em uma API limitada pelo preload.
- Comandos não são recebidos como shell arbitrário.
- Links externos abrem no navegador do sistema. O renderer envia apenas um
  identificador, e o processo principal abre somente URLs de uma lista fixa.
- A sessão Epic é cifrada com `safeStorage`; o login exige backend seguro do
  sistema operacional. No Linux, o app recusa o backend `basic_text`.
- O login ocorre em uma janela isolada e temporária; o código de autorização
  é capturado no processo principal e enviado diretamente ao Legendary, sem
  passar pelo renderer ou aparecer para cópia.
- O `user.json` necessário ao Legendary existe somente em um diretório tmpfs
  privado durante operações; ele é removido ao concluir ou cancelar.

## Navegação da biblioteca

A barra lateral filtra a coleção por plataforma, tipo de acesso, instalação e
favoritos. A pesquisa e os filtros consultam SQLite por IPC. A seção Epic
sincroniza automaticamente ao conectar a conta ou na primeira abertura sem
histórico; também oferece atualização manual.

## Investigação da integração Epic

- O [Heroic declara usar Legendary](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher)
  como backend para Epic; o [Legendary independente](https://github.com/legendary-gl/legendary)
  oferece autenticação, listagem, instalação, atualização e inicialização de jogos.
- A documentação da Epic para launchers de terceiros descreve o uso de um
  exchange code fornecido pelo Epic Games Launcher ao jogo. Ela não documenta
  uma API pública geral para consultar e instalar a biblioteca pessoal de um
  launcher independente
  ([documentação](https://dev.epicgames.com/docs/epic-online-services/accounts-and-social/eos-epic-account-services/auth-interface/integrate-a-third-party-launcher-with-egs)).
- Legendary é GPL-3.0-or-later. O app baixa o binário oficial por usuário,
  valida o SHA-256 publicado na API de releases e o executa como backend
  independente do Heroic.
- Em Configurações, instale/verifique o Legendary e conecte a conta na janela
  de login integrada. O app detecta o fim da autenticação e sincroniza a
  biblioteca automaticamente, sem pedir para copiar códigos. Também é possível
  atualizar a seção Epic manualmente. Os jogos são gravados no SQLite e falhas
  de sincronização não removem dados previamente importados.
- A API da Epic usada pelo Legendary não é uma API pública geral documentada
  para bibliotecas; alterações do serviço podem interromper login ou sync. A
  página de cada jogo Epic permite instalar, acompanhar o progresso, cancelar
  a instalação e iniciar jogos já instalados. A integração Steam ainda não
  executa instalações ou inicializações.
- A tela de detalhes combina três fontes: os metadados do Legendary, o tamanho
  informado por `legendary info` (guardado por versão do jogo) e a página pública
  da loja Epic (`store-content.ak.epicgames.com`, guardada por 7 dias). Essa
  última não é uma API documentada e não cobre todos os jogos; sem ela, a tela
  mostra só os dados locais.
- Ao instalar, um diálogo mostra os tamanhos e permite escolher a pasta, o
  prefixo do Wine e a versão do Proton (as do Steam e do Heroic são detectadas).
  No Linux, os jogos abrem com o `umu-run`, do umu-launcher, que precisa estar
  instalado no sistema.
- A opção “Desconectar neste dispositivo” remove somente a credencial local
  cifrada para permitir testar novamente o login; jogos sincronizados e
  histórico local são preservados.
- O cache existente do Heroic pode ser uma fonte de importação pontual, mas
  não é uma dependência de execução.
- O app gerencia a instalação do binário estável oficial por usuário, valida o
  SHA-256 publicado na API de releases do GitHub e não altera o sistema. O
  botão “Instalar / verificar Legendary” em Configurações executa essa etapa.

### Pré-requisitos do login Epic

O código já contém um fluxo de login. Antes de considerá-lo pronto para
distribuição, é preciso concluir estes itens:

- [x] Mostrar o aviso de risco. Ele aparece no card “Epic Games”, em
  Configurações, junto ao botão de conexão. Não há confirmação extra.
- [ ] Resolver o armazenamento dos tokens, que o Legendary grava em texto puro no
  `user.json`. Hoje o app cifra a credencial persistente com `safeStorage`, mas
  o `user.json` ainda existe em texto puro, em tmpfs privado, durante as
  operações. Falta decidir se essa proteção é suficiente. Esse mecanismo só
  funciona no Linux.
- [ ] Revisar o [EULA da Epic Games Store](https://legal.epicgames.com/store/eula).

## Licenças e avisos

- O OneShelf (Biblioteca Unificada) é distribuído sob a [licença MIT](LICENSE).
- O Legendary é um programa separado, licenciado sob GPL-3.0-or-later
  ([código-fonte](https://github.com/legendary-gl/legendary),
  [licença](https://github.com/legendary-gl/legendary/blob/master/LICENSE)).
  O app baixa o binário do repositório oficial e o executa como processo
  independente. O OneShelf não inclui o binário no instalador nem copia ou
  modifica o código do Legendary.
- O OneShelf não é afiliado à Epic Games nem endossado por ela.
- O Legendary não é um cliente oficial da Epic. O uso pode estar sujeito a
  restrições nos termos da Epic, com possível risco para a conta do usuário.
