# Como contribuir

Obrigado pelo interesse no **Charlinho Spec Studio**! Correções, melhorias,
novas animações do Charlinho e ideias são bem-vindas.

> *English speakers:* issues and pull requests in English are welcome too.
> The code and UI use Portuguese names, so please follow that in code.

## Antes de começar

- **Bug ou ideia pequena:** abra uma issue descrevendo o que aconteceu (ou o que
  você quer), como reproduzir e o que esperava. Prints ajudam muito.
- **Mudança maior** (nova aba, nova integração, mudança no protocolo com o
  Claude Code): abra uma issue antes para combinarmos a abordagem.
- **Falha de segurança:** não abra issue pública; veja a seção
  [Segurança](#segurança).

## Ambiente

Requisitos: **Node.js 20+** e **git**. Opcionais, conforme o que você for mexer:

- [Claude Code](https://claude.com/claude-code) (`claude`): sessões pelo painel;
- [Spec Kit](https://github.com/github/spec-kit) (`specify`): inicialização de projetos;
- Docker: tela de containers;
- Google Chrome: geração do GIF, dos prints e do vídeo.

```bash
git clone https://github.com/juniorperfoll/charlinho-spec-studio.git
cd charlinho-spec-studio
npm install
npm start -- /caminho/de/um/projeto-com-spec-kit   # http://localhost:4321
```

Sem argumentos, o painel usa a lista de `projetos.json` (veja
`projetos.example.json`) ou começa vazio, e você adiciona projetos pela tela.

Mudanças em `public/` aparecem ao recarregar a página; mudanças em `src/`
exigem reiniciar o servidor.

## Organização do código

| Pasta | O que tem |
| --- | --- |
| `src/` | Servidor HTTP sem framework: leitura das specs (`leitor.js`), edição de `tasks.md` e status (`editor.js`), git, Docker, sessões do Claude Code (`sessoes.js`), projetos e `specify init`. |
| `public/` | Interface em JavaScript puro (módulos ES), sem etapa de build. O Charlinho fica em `charlinho.js` (Phaser) e os sons em `sons.js` (Web Audio). |
| `test/` | Testes com `node:test`. `fixtures/` tem um projeto Spec Kit de exemplo e versões falsas do `claude` e do `specify`. |
| `scripts/` | Geradores de mídia do README e do vídeo (Chrome sem janela). |
| `docs/` | GIF e prints usados no README. |

## Diretrizes

- **Poucas dependências.** Hoje só o Phaser (e o `gifenc` em desenvolvimento).
  Prefira a biblioteca padrão do Node e APIs do navegador; proponha uma
  dependência nova na issue antes.
- **Sem etapa de build.** O navegador carrega `public/` direto.
- **Português no código e na interface:** nomes de variáveis, funções, rotas e
  mensagens em português do Brasil, sem abreviações obscuras.
- **Estilo:** siga o do arquivo que você está editando (2 espaços, aspas
  simples, ponto e vírgula, `const` por padrão).
- **Os arquivos do usuário são sagrados.** O painel lê e edita specs de projetos
  reais: escritas devem mudar só o necessário (por exemplo, a linha de uma
  tarefa em `tasks.md`), nunca reformatar o arquivo inteiro.
- **Acessibilidade e movimento:** mantenha os rótulos (`aria-label`, `title`) e
  respeite `prefers-reduced-motion`. Som novo precisa respeitar o botão de mudo.
- **Charlinho novo comportamento:** cada fase tem animação em `charlinho.js` e,
  se tiver som, um gatilho em `sons.js`. Depois rode `npm run gif` para
  atualizar o README.

## Testes

```bash
npm test
```

- Toda mudança em `src/` precisa de teste em `test/painel.test.js`.
- Os testes não chamam o Claude Code, o `specify` nem a internet: use os falsos
  de `test/fixtures/` (variáveis `CLAUDE_BIN` e `SPECIFY_BIN`) e repositórios
  git temporários.
- Mudança visual: confira no navegador nos temas claro e escuro e, se mudar algo
  que aparece no README, rode `npm run prints`.

## Pull requests

1. Faça um fork e crie uma branch a partir de `main` (`git checkout -b minha-melhoria`).
2. Faça commits pequenos, com mensagem no imperativo e em português
   (por exemplo: `Adiciona filtro por autor na aba Git`).
3. Rode `npm test` e confira que passa.
4. Abra o PR explicando **o que** mudou, **por quê** e **como testar**. Para mudanças
   visuais, inclua um print ou GIF.
5. Mantenha o PR focado em um assunto; melhorias não relacionadas vão em outro PR.

## Segurança

O painel executa o Claude Code, o `git`, o `docker` e o `specify` com as
permissões de quem o roda, então segurança vem antes de conveniência. Não
relaxe estas regras sem discutir antes numa issue:

- o servidor escuta só em `127.0.0.1` e recusa `Host` diferente de localhost e
  `Origin` de outros sites;
- escritas exigem `application/json` (bloqueia formulários de outros sites);
- leitura e escrita de arquivos ficam restritas a `.md` dentro de `specs/<spec>/`;
- nada de montar comandos de shell com texto vindo da tela: use `execFile` /
  `spawn` com lista de argumentos e valide os valores;
- URLs de remotos git aparecem sem credenciais.

Encontrou uma vulnerabilidade? Use **Security › Report a vulnerability** no
GitHub (relato privado) em vez de abrir uma issue pública.

## Licença

Ao contribuir, você concorda que sua contribuição será licenciada sob a
[licença MIT](LICENSE) do projeto.
