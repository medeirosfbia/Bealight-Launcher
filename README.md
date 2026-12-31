# Bealight

Suas bibliotecas de jogos em um lugar só. Aplicação desktop em Electron.

## Desenvolvimento

Na raiz deste projeto:

```bash
npm install
npm start
```

O banco SQLite é criado em `~/.config/Bealight/biblioteca.db` no Linux. Quem usou o
app com o nome antigo continua em `~/.config/Biblioteca Unificada`: o Electron usa o
nome do app na chave que cifra a sessão Epic, e trocá-lo faria a pessoa perder o login.
Os arquivos JSON originais não são modificados pela aplicação.

## Windows

O suporte ao Windows é experimental: ainda falta testar em um computador de verdade.

- Desenvolvimento: `npm install` e `npm start`, como no Linux. Os dados ficam em
  `%APPDATA%\Bealight`.
- Instalador: vem da release, ou de `npm run make` no próprio Windows. Ele não é assinado, então
  o Windows mostra um aviso do SmartScreen ao abrir.
- Os jogos da Epic abrem direto, sem Wine. O app os reconhece pelos programas abertos de dentro
  da pasta do jogo, porque muitos começam por um iniciador que fecha em seguida.
- A Steam é encontrada pelo registro do Windows, e o Heroic, em `%APPDATA%\heroic`.
- Os jogos instalados pelo programa da Epic aparecem como instalados, depois de conectar a conta.
  O app só lê os arquivos dele, em `%ProgramData%\Epic`: jogar abre o jogo por lá, e desinstalar
  continua sendo feito nele.
- Ainda não há Game Pass. Jogos que exigem permissão de administrador não abrem quando foram
  instalados pelo Bealight.

## Publicar uma versão

O GitHub Actions (`.github/workflows/build.yml`) testa o app e gera os arquivos para Windows
(`.exe`) e Linux (`.AppImage`, `.rpm`, `.deb` e `.zip`) a cada envio à `main`. Uma tag também
cria um rascunho de release com eles:

```bash
git tag v1.0.0-beta.1
git push origin v1.0.0-beta.1
```

O rascunho só fica público ao clicar em "Publish release", na página de releases do GitHub. A
versão do app vem da tag, e um hífen nela marca a release como pré-release. O texto inicial fica
em `.github/release-notes.md`.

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
- A chave da Steam segue a mesma regra: cifrada com `safeStorage`, enviada só à Steam e
  nunca devolvida ao renderer.
- O `user.json` necessário ao Legendary existe só durante as operações e é removido ao
  concluir ou cancelar. No Linux, ele fica em um diretório tmpfs privado, em RAM. O Windows não
  tem um equivalente: o arquivo passa pelo disco, em `%LOCALAPPDATA%\Bealight\epic-session`, e
  o que sobrar de um fechamento inesperado é apagado quando o app abre.

## Navegação da biblioteca

A Biblioteca reúne todas as lojas em uma lista, com os números de cada uma e filtros
por loja, instalação, favoritos e conteúdo adicional. A pesquisa e os filtros
consultam SQLite por IPC. A Epic sincroniza ao conectar a conta ou na primeira
abertura sem histórico, e também pelo botão “Sincronizar”.

## Biblioteca Steam

Em Contas, a pessoa cola uma chave da API da Steam. Com ela o app lê os jogos comprados, os
gratuitos já jogados, o tempo de jogo e a última vez. Capas e descrições vêm da loja, em
português. O que está instalado vem dos arquivos do cliente da Steam, relidos sempre que a
janela volta a ficar ativa. Instalar, jogar e desinstalar abrem o próprio cliente por
endereços `steam://`. No Linux, ao jogar com a Steam fechada, ela
inicia na bandeja (`-silent`).

Jogos instalados pela Steam que não são da conta, como os da família, entram na biblioteca
sozinhos. Os da família que não estão instalados ainda não são importados.

## Jogos instalados pelo Heroic

Os jogos da Epic que o Heroic instalou aparecem como instalados. O app só lê os arquivos
dele: jogar abre o jogo pelo próprio Heroic, com o prefixo e os saves de lá, e desinstalar
continua sendo feito nele. Os jogos adicionados manualmente ao Heroic também aparecem, em
"Outros", enquanto o executável existir.

## Jogos externos da Steam

Os jogos de fora da loja adicionados à Steam também entram em "Outros", com as capas
escolhidas lá, e abrem pela própria Steam. Se o mesmo arquivo também estiver no Heroic, só
o do Heroic aparece.

## Ficha única por jogo

Cópias do mesmo jogo em lojas diferentes aparecem como um só na biblioteca, e a página dele
mostra cada cópia. A comparação usa o título, sem símbolos e sem edições como "Game of the
Year" ou "Deluxe". Itens da mesma loja nunca são unidos, nem versões vendidas como outro
produto, como "Definitive" e "Remastered". As regras estão em `src/game-groups.js`.

## O que jogar

Sugere um jogo da própria biblioteca, com o motivo, e mais três ideias. Dá para escolher entre
nunca jogados e jogos para retomar, e entre os instalados e a biblioteca toda. O sorteio
(`src/renderer/suggestions.ts`) favorece os favoritos e o que nunca foi jogado, e deixa para trás
o que foi jogado nas últimas duas semanas. Tudo acontece no computador.

O tempo de jogo vem da Steam (da conta e, para os jogos da família, dos arquivos do cliente) e do
Heroic. A Epic não o informa, então um jogo aberto só pelo
programa dela aparece como "sem registro". "Não sugerir mais" tira um jogo dali, e a página ou o
menu dele desfaz.

## Onde parei

Na página do jogo dá para anotar onde a pessoa parou. A nota vale para todas as cópias do jogo,
fica só no banco local e aparece em "O que jogar", onde o jogo passa a ter mais chance de ser
sugerido. Quem tem nota conta como já jogado, mesmo sem registro da loja. Sair da página com o
texto aberto também guarda; só "Cancelar" descarta.

## Saves na nuvem da Epic

Nos jogos da Epic instalados pelo Bealight e que têm saves na nuvem, o app sincroniza ao abrir e
ao fechar o jogo. A página do jogo mostra a situação e permite sincronizar na hora ou desligar o
automático. Os jogos do Heroic continuam por conta dele.

- A decisão compara o conteúdo dos arquivos com o da última sincronização, e não só as datas
  (`src/epic/cloud-saves.js`). Se os dois lados mudaram, ou se são diferentes na primeira vez, a
  pessoa escolhe qual manter.
- Antes de cada troca, uma cópia vai para `epic/save-backups`, na pasta de dados do app. Ficam as
  10 últimas de cada jogo.
- O que vem da nuvem é baixado para uma pasta à parte antes de substituir os saves. Depois de um
  envio, o app baixa tudo de novo para confirmar.
- Sem internet, o jogo abre mesmo assim e o app avisa que não sincronizou.
- Em um prefixo do Wine novo, a pasta dos saves pode só existir depois da primeira abertura. O
  jogo então começa do zero e, ao fechá-lo, o app pede para escolher entre os dois na página dele.
- Remover o prefixo ao desinstalar apaga os saves que estiverem nele. O app avisa quando os mais
  novos ainda não foram enviados.

## Categorias e coleções

As categorias são automáticas e aparecem em "Coleções", na biblioteca, na página do jogo e em
"O que jogar". O gênero vem das etiquetas da comunidade da Steam, e o "com quem jogar", dos modos
que o estúdio informa (`src/categories.js`). Os jogos de outras lojas são procurados pelo nome no
catálogo público da Steam (`src/catalog.js`): só o nome do jogo é enviado, sem conta nem chave, uma
vez por jogo. Quem não é encontrado fica em "Sem gênero" e é procurado de novo depois de 30 dias.
"Seu histórico" sai do tempo de jogo guardado no computador.

As coleções são criadas pela pessoa e ficam só no banco local (`src/collections.js`). Excluir uma
coleção não mexe nos jogos.

## Armazenamento

A barra no fim do menu mostra o espaço livre e abre a lista dos jogos por tamanho. Ali se
desinstala: os da Epic pelo próprio app, os da Steam pela janela dela. Os que o
Heroic instalou são desinstalados por lá. Os adicionados manualmente não têm desinstalador, e
o app abre a pasta deles.

- Instalados: o app soma os arquivos da pasta do jogo (`src/storage.js`). O que o Proton e o
  cache de shaders guardam aparece à parte. Atalhos para programas em pastas do sistema, como
  `/usr/bin`, não são medidos.
- Steam não instalados: o tamanho vem do cache do cliente da Steam (`appcache/appinfo`), lido
  em `src/steam/app-sizes.js`. O formato não é documentado e pode mudar em uma atualização;
  nesse caso, o tamanho aparece como não informado.
- Epic não instalados: o tamanho vem do Legendary, ao abrir a página do jogo ou pelo botão
  “Buscar agora” da lista.

## Lojas

Epic e Steam abrem dentro da janela, cada uma em um `WebContentsView` com sandbox,
sessão própria e sem preload: a página não acessa o app nem a credencial do
Legendary. Por isso o login feito na loja é separado do login em Contas.

- Só há navegação por HTTPS, e a barra mostra sempre o endereço atual.
- Links da loja abrem no mesmo lugar; links de outros sites vão para o navegador do
  sistema; pop-ups de pagamento e login abrem em uma janela isolada.
- Downloads, câmera, localização, notificações e abertura de outros programas são
  negados.

Na página de um jogo que a pessoa já tem, em qualquer das lojas ou pela Família Steam, uma
faixa avisa. A comparação é feita no computador, com o endereço e o título da página
(`src/store-ownership.js`). Em pacotes das duas lojas e no carrinho da Steam, o app também lê
quais jogos a página lista, em um mundo isolado e sem alterar nada (`src/store-readers.js`). O
carrinho da Epic ainda não é verificado.

## Visual

A cor vem principalmente da arte dos jogos: o destaque da biblioteca e a página de cada
jogo usam a imagem horizontal da loja; as listas usam a capa vertical. Há dois temas,
“Impacto” (principal) e “Menta”, escolhidos em Configurações; a logo é a mesma nos dois.
A faixa de destaque da biblioteca também é escolhida ali, ou desativada.
As cores e a escala de texto ficam nas variáveis do início de `index.css`; use sempre os
tamanhos da escala. A fonte Hanken Grotesk (licença OFL-1.1) vem no app.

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
- Em Contas, conecte a conta na janela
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
- Ao jogar, o Legendary só fornece os parâmetros, e o app abre o jogo. O
  identificador do umu vem da lista incluída no Proton (GE ou UMU). Em jogos com
  verificação de posse, o comprovante fica em tmpfs, é liberado apenas para o
  contêiner do Proton e é apagado quando o jogo fecha.
- Alguns jogos precisam de componentes que o Wine não traz completos, como o
  `d3dcompiler_47`. Antes de abrir o jogo, o app consulta a
  [lista de correções do projeto Heroic](https://github.com/Heroic-Games-Launcher/known-fixes)
  (baixada inteira e guardada por um dia) e instala no prefixo o que faltar com o
  winetricks do Proton GE ou UMU. Seguindo a mesma lista, ele também roda uma vez
  por prefixo os instaladores que vêm com o jogo (Fall Guys) e abre alguns jogos
  (GTA V, Red Dead Redemption 2) por um
  [EpicGamesLauncher.exe simulado](https://github.com/BananaWorks07/heroic-epic-integration),
  baixado em versão fixa com SHA-256 conferido. O resto da lista é ignorado, e
  essas correções só valem no Linux.
- O app acompanha cada jogo aberto por um log próprio, em `epic/logs`. Se o jogo
  mostrar uma caixa de erro nos primeiros 90 segundos, ele é encerrado e a
  mensagem aparece no app. As janelas de preparo e de depuração do Proton e o
  relator de falhas da Unity ficam ocultos.
- A opção “Desconectar neste dispositivo” remove somente a credencial local
  cifrada para permitir testar novamente o login; jogos sincronizados e
  histórico local são preservados.
- O cache existente do Heroic pode ser uma fonte de importação pontual, mas
  não é uma dependência de execução.
- O app gerencia a instalação do binário estável oficial por usuário, valida o
  SHA-256 publicado na API de releases do GitHub e não altera o sistema. O
  botão “Instalar ou verificar” em Configurações executa essa etapa.

### Pré-requisitos do login Epic

O código já contém um fluxo de login. Antes de considerá-lo pronto para
distribuição, é preciso concluir estes itens:

- [x] Mostrar o aviso de risco. Ele aparece no card “Epic Games”, em
  Contas, junto ao botão de conexão. Não há confirmação extra.
- [ ] Resolver o armazenamento dos tokens, que o Legendary grava em texto puro no
  `user.json`. Hoje o app cifra a credencial persistente com `safeStorage`, mas
  o `user.json` ainda existe em texto puro, em tmpfs privado, durante as
  operações. No Windows ele passa pelo disco. Falta decidir se essa proteção é
  suficiente.
- [ ] Revisar o [EULA da Epic Games Store](https://legal.epicgames.com/store/eula).

## Licenças e avisos

- O Bealight é distribuído sob a [licença MIT](LICENSE).
- O Legendary é um programa separado, licenciado sob GPL-3.0-or-later
  ([código-fonte](https://github.com/legendary-gl/legendary),
  [licença](https://github.com/legendary-gl/legendary/blob/master/LICENSE)).
  O app baixa o binário do repositório oficial e o executa como processo
  independente. O Bealight não inclui o binário no instalador nem copia ou
  modifica o código do Legendary.
- O `EpicGamesLauncher.exe` simulado é um programa separado, de BananaWorks07, sob
  [licença MIT](https://github.com/BananaWorks07/heroic-epic-integration/blob/main/LICENSE).
  Ele é baixado só quando um jogo precisa e não vem no instalador.
- O Bealight não é afiliado à Epic Games nem endossado por ela.
- O Legendary não é um cliente oficial da Epic. O uso pode estar sujeito a
  restrições nos termos da Epic, com possível risco para a conta do usuário.
