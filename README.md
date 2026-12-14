# Charlinho Spec Studio — para o GitHub Spec Kit

<p align="center">
  <img src="docs/charlinho.gif" alt="O Charlinho, mascote do painel, animado em cada fase do Spec Kit: dormindo, farejando a ideia, tirando dúvidas, desenhando o plano, conferindo tarefas, correndo na implementação, latindo quando precisa de você, empilhando containers e comemorando a entrega" width="540">
</p>

<p align="center">
  <img src="docs/prints/quadro.png" alt="Quadro do painel com as specs por fase e o Charlinho correndo na implementação" width="880">
</p>

| Detalhe da spec e comandos do Claude Code | Aba Git (tema claro) |
| --- | --- |
| <img src="docs/prints/detalhe.png" alt="Detalhe de uma spec: situação, próximo passo, botões dos comandos /speckit e commits" width="430"> | <img src="docs/prints/git.png" alt="Aba Git: branch atual, push e pull pendentes, linha do tempo de commits ligada às specs" width="430"> |

> Os prints usam um projeto de demonstração (Loja Aurora), gerado por `npm run prints`.

Painel local para acompanhar e controlar as specs de projetos que usam
[GitHub Spec Kit](https://github.com/github/spec-kit). Lê `specs/NNN-nome/` e
`.specify/` direto do disco, sem banco (Node 20+). Única dependência:
[Phaser](https://phaser.io) 3, para animar o mascote Charlinho.

## Uso

```bash
npm install          # baixa o Phaser
npm start            # http://localhost:4321
PORTA=5000 npm start
```

### Projetos

Gerencie pela interface, no botão **Projetos** (ou em “⚙ Gerenciar projetos…”
no seletor):

- **Adicionar pelo caminho**: aceita `~/...`. A pasta precisa ter `.specify/` ou
  `specs/`.
- **Descobrir**: procura, um nível abaixo da pasta informada (ex.: `~/Projetos`),
  as pastas com Spec Kit e mostra quantas specs cada uma tem; adiciona com um clique.
- **Renomear** (clique no nome), **reordenar** (↑ ↓) e **remover** (não apaga
  arquivos; encerra as sessões do Claude abertas naquele projeto).

A lista fica em `projetos.json` (fora do git). Também dá para passar caminhos
na linha de comando — `npm start -- ../projeto-a ../projeto-b` — e, nesse caso,
o que for alterado pela interface passa a ser gravado em `projetos.json`.

## O que mostra

- **Quadro** (kanban) e **Lista** das specs por fase.
- Fase derivada dos artefatos:

  | Fase | Regra | Próximo comando sugerido |
  | --- | --- | --- |
  | Especificada | só `spec.md` | `/speckit-clarify` ou `/speckit-plan` |
  | Clarificada | `spec.md` com `### Session` em Clarifications | `/speckit-plan` |
  | Planejada | `plan.md` | `/speckit-tasks` |
  | Tarefas geradas | `tasks.md`, nenhuma tarefa marcada | `/speckit-analyze` e `/speckit-implement` |
  | Em implementação | ao menos uma tarefa `[X]` | `/speckit-implement` |
  | Implementada | todas as tarefas `[X]` ou `**Status**: Implementada` | — |

- Progresso de `tasks.md` por fase/história (`[P]`, `[USn]`), checklists,
  marcadores `[NEEDS CLARIFICATION`, contratos, spec ativa (`.specify/feature.json`),
  versão do Spec Kit, branch atual, branch mesclada em `main`, último commit e
  alterações em `specs/` ainda sem commit.
- Visualizador dos artefatos (spec, plan, research, data-model, quickstart,
  tasks, contracts, checklists) e da constituição.
- Atualiza sozinho quando os arquivos mudam (SSE + `fs.watch`), inclusive
  enquanto o Claude Code executa `/speckit-implement`.

## Git

Aba **Git** (o contador `↑N` na aba mostra commits ainda não enviados):

- **Situação**: branch atual e upstream (ou “ainda não publicada”), commits a
  enviar (push) e a receber (pull), alterações locais (preparadas, modificadas,
  novas, conflitos), stash, remoto e quando foi o último fetch. Botão
  **git fetch** (`--all --prune`, não altera seus arquivos).
- **Linha do tempo de commits** de todas as branches ou de uma só, com filtro.
  Cada commit mostra se já foi **enviado** ao remoto ou é só **local**, a spec
  ligada pela convenção `spec NNN:` (clique abre a spec), branches e tags, e
  arquivos/linhas alterados. Clique abre o detalhe com a mensagem completa,
  arquivos e o **diff** colorido.
- **Branches** locais (upstream, ↑↓, mesclada) e remotas, **tags** e a
  **árvore de trabalho**.
- **Pull requests** (estado, checks, revisão) e **GitHub Actions** (execuções e
  resultado), via GitHub CLI `gh`, se instalado e logado; cache de 1 min.
- No detalhe da spec, a seção **Commits** lista os commits daquela spec.
- Ao vivo: o painel observa `.git/HEAD`, `logs` e `refs`. Commit novo, push e
  fetch aparecem como aviso, com som do Charlinho. Alterações na árvore de
  trabalho são relidas a cada 20 s enquanto a aba Git está aberta.

URLs de remoto com credenciais (`https://token@...`) são mostradas sem o token.

## Inicializar o Spec Kit num repositório

Na janela **Projetos**, o quadro **Inicializar o Spec Kit numa pasta** roda o
`specify init` sem precisar do terminal:

- **Pasta/repositório existente** (`specify init --here --force`) ou **criar pasta
  nova** dentro de uma pasta-mãe (`specify init <nome>`).
- Opções: agente (Claude Code por padrão), scripts `sh`/PowerShell, numeração das
  branches (`001…` ou data e hora), criar git e adicionar ao painel ao terminar.
- Antes de rodar, o painel mostra o destino e avisa: pasta já com `.specify/`
  (recusa e oferece só adicionar), pasta com arquivos (pede confirmação, porque o
  specify mescla `.specify/`, `.claude/` e `CLAUDE.md` com o que existe) e
  alterações sem commit no git (recomenda commitar antes).
- A saída do `specify` aparece ao vivo; ao terminar, o projeto entra no painel.
- **Descobrir** também lista repositórios git sem Spec Kit, com o botão
  **Inicializar Spec Kit**. Em “Adicionar pelo caminho”, uma pasta sem Spec Kit
  oferece inicializar.
- Usa o `specify` do PATH (ou `SPECIFY_BIN`); sem ele, tenta `uvx --from
  git+https://github.com/github/spec-kit.git specify` (baixa da internet).

## Apresentação (splash)

Na primeira vez que cada projeto é aberto no painel, o Charlinho apresenta todas
as fases em tela cheia: dormindo → especificada → clarificada → planejada →
tarefas → implementando → aguardando → containers → implementada (~15 s).
**Pular apresentação**, Esc ou Enter entram direto. Clique no logo (patinha) para
rever. O “já vi” fica salvo no navegador, por projeto.

## Containers (Docker)

Se o projeto tem `docker-compose.yml`/`compose.yaml`, aparece o botão
**Containers n/m** no topo (ponto verde = todos no ar, amarelo = parcial).

- **Subir** (`docker compose up -d`) e **Parar** (`docker compose stop`) pela tela
  de containers, com a saída do compose ao vivo.
- Enquanto sobem, o Charlinho opera um guindaste que empilha um contêiner por
  serviço: cinza (sem container), amarelo piscando (iniciando), azul ▶ (rodando),
  verde ✓ (saudável, pelo healthcheck), vermelho (erro). Tudo pronto: ele pula.
  Cada contêiner encaixando tem som.
- O servidor escuta `docker events`: containers do projeto subindo **por fora do
  painel** (Claude Code no `/speckit-implement`, terminal) também abrem a animação,
  com o título “iniciado fora do painel”. Nesse caso a tela fecha sozinha quando
  tudo fica pronto. Containers de outro projeto acompanhado viram aviso.
- Serviços com `profiles` só aparecem quando já têm container.

## Tema

Botões no topo: **automático** (segue o sistema), **claro** ou **escuro**. A
escolha fica salva no navegador e é aplicada antes de a página desenhar.

## Charlinho

Mascote do painel: um cachorrinho desenhado em vetor com Phaser
(`public/charlinho.js`, sem imagens externas). Ele mostra a fase da spec em foco
(a aberta no detalhe; senão a ativa no Spec Kit; senão a mais recente em andamento):

| Fase | Animação | Som |
| --- | --- | --- |
| Especificada | fareja o chão e uma lâmpada acende | farejadas curtas e um sino |
| Clarificada | inclina a cabeça; `?` viram `!` | assobio que sobe e um “plim” |
| Planejada | sentado, lendo a planta enquanto o lápis traça o plano | lápis rabiscando |
| Tarefas geradas | confere a prancheta item a item | uma nota mais aguda a cada item |
| Em implementação | corre com engrenagens girando e a barra real de progresso | patinhas no chão e cliques de engrenagem |
| Implementada | pula de alegria com confete e um ossinho | fanfarra, “boing” no pulo e aterrissagem |
| Aguardando você | late quando o Claude espera resposta no console | “Au!” |
| Sem specs | dorme | ronco e assobio de soltar o ar |
| Containers subindo | guindaste empilha um contêiner por serviço | batida metálica por contêiner, acorde quando tudo fica pronto |

Clique no Charlinho ou na trilha de fases para ver cada animação (prévia de 9 s).

Os sons são sintetizados na hora com Web Audio (`public/sons.js`, sem arquivos de
áudio). Para não incomodar: só tocam depois do primeiro clique na página (regra
dos navegadores), por 7 s a cada mudança de fase; fora disso só o latido de
“aguardando” se repete, a cada 9 s. A aba em segundo plano fica muda. O botão
**som/mudo** no canto do Charlinho liga e desliga (preferência salva no navegador).
Para depurar, rode `window.__depurarSons = true` no console.

## O que controla

- Marcar/desmarcar tarefas: reescreve só a linha `- [ ] Tnnn` em `tasks.md`.
- Alterar o `**Status**` em `spec.md` (Draft, Em clarificação, Planejada,
  Em implementação, Implementada, Pausada, Cancelada).
- Copiar o próximo comando `/speckit-*` para colar no Claude Code.

As alterações ficam no repositório do projeto; faça o commit por lá.

## Executar comandos e responder pelo painel

O painel dirige o Claude Code (`claude -p` em stream-json bidirecional,
`--permission-prompt-tool stdio`) no diretório do projeto:

- **Executar**: no detalhe da spec, botões `/clarify`, `/plan`, `/tasks`,
  `/analyze`, `/implement`, `/converge`, `/checklist`; no topo, **+ Nova spec**
  (`/speckit-specify`). Dá para mandar argumentos ou mensagem livre.
- **Responder**: pedidos de permissão (Bash, Edit, Write…) aparecem como cartões
  com *Permitir*, *Permitir sempre* e *Negar* (com motivo); perguntas do
  `AskUserQuestion` (ex.: `/speckit-clarify`) aparecem com as opções e *Outro*.
  O campo de mensagem continua a conversa na mesma sessão.
- **Modos de permissão**: perguntar tudo (padrão), aceitar edições, só planejar,
  ou sem perguntas (`bypassPermissions`, perigoso).
- **Sessões**: botão *Sessões* lista as conversas do projeto, com contador de
  pedidos pendentes. *Interromper* para o turno; *Encerrar* mata o processo — a
  próxima mensagem retoma com `claude --resume`. Histórico em `dados/sessoes/`.
- O Spec Kit atua na branch/feature ativa (`.specify/feature.json`); o painel
  avisa quando a spec escolhida não é a ativa. O painel não troca de branch.
- `CLAUDE_BIN` muda o executável (padrão `claude`).


### Regerar as mídias

`docs/charlinho.gif` é gravado das animações reais do Charlinho (Phaser) num
Chrome sem janela:

```bash
npm install
npm run gif          # docs/charlinho.gif (README)
npm run prints       # docs/prints/*.png, com um projeto de demonstração
npm run video        # midia/charlinho-linkedin.mp4: 1080x1080, ~30 s, com som (fora do git)
```

Todos usam o Chrome sem janela (`CHROME=/caminho/do/chrome` se não estiver no
lugar padrão do macOS). O vídeo é regravado com o `avconvert` do macOS num MP4
comum, aceito pelas redes sociais.

## Segurança

Escuta só em `127.0.0.1`, recusa `Host` diferente de localhost (DNS rebinding),
exige `application/json` nas escritas (bloqueia formulários de outros sites) e
recusa `Origin` de outros sites e só lê/escreve arquivos `.md` dentro de
`specs/<spec>/`. Como o painel executa o Claude Code com seus privilégios,
não exponha a porta fora da máquina.

## Testes

```bash
npm test
```

## Contribuir

Contribuições são bem-vindas! Veja o [guia de contribuição](CONTRIBUTING.md).

## Licença

[MIT](LICENSE).
