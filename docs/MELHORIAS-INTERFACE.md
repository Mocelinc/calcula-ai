# Melhorias de interface e foto do produto

> **Registro histórico.** Este documento conta como foi a revisão de interface
> feita antes da reorganização da pasta `js/`. As mudanças descritas aqui **já
> foram aplicadas** e fazem parte da `main`. Onde o texto diz que nada foi
> commitado, que falta testar ou que há próximos passos, ele fala daquele
> momento, não de hoje.
>
> Os caminhos de arquivo (`js/ui/...`, `js/storage.js` e outros), os comandos e
> os nomes de branch também são os da época. Para saber como o projeto está
> agora, veja o [`CLAUDE.md`](../CLAUDE.md) e o [`DESIGN.md`](DESIGN.md).

Registro do que foi feito na revisão de interface do Calcula.AI (foco no
navegador do PC), para outra conversa aplicar, conferir ou continuar.

## Estado atual

- Tudo já está **implementado** no branch `feat/interface-pc-e-foto-produto`,
  criado a partir de `main` (commit `62c61f5`).
- **Nada foi commitado.** As mudanças estão na árvore de trabalho desse branch.
  O `main` está intacto.
- Se o branch for descartado, este arquivo serve de roteiro para refazer as
  mudanças. Cada item diz o que muda, por quê, em quais arquivos e como conferir.

Para conferir o diff:

```bash
git switch feat/interface-pc-e-foto-produto
git status
git diff --stat
```

Para ver o app (na pasta do projeto):

```bash
python -m http.server 8080
```

Abra `http://127.0.0.1:8080/` com a janela do navegador em **1440×900**
(tamanho de PC). Se já abriu o app antes, force a atualização: o service
worker e o cache do navegador podem servir arquivos antigos (Ctrl+Shift+R,
ou desregistre o service worker nas ferramentas do desenvolvedor).

Regras do projeto que todas as mudanças seguem (ver `CLAUDE.md` e
`docs/DESIGN.md`): cor só por variável de `css/themes.css`, sem build,
funciona offline, módulos de `js/ui/` conversam só pela fachada `UI`,
texto em português do Brasil.

---

## Resumo

| # | Melhoria | Tela | Situação |
| --- | --- | --- | --- |
| 01 | Calculadora em 2 colunas, com preço e ações no topo da direita | Calculadora | Feito e conferido |
| 02 | Margem de lucro com chips + "Outro…" em vez de 4 controles | Calculadora | Feito e conferido |
| 03 | Composição do preço numa barra em CSS; Chart.js removido | Calculadora | Feito e conferido |
| 04 | Estoque e Impressoras em cartões de leitura, edição em janela | Estoque, Impressoras | Feito e conferido |
| 05 | Uma largura só para cabeçalho, resumo e tabela | Todas as listas | Feito e conferido |
| 06 | Campos de data no tema escuro e "NaN kg" | Vendas, Despesas, Painel | Feito e conferido |
| 07 | Vendas e Despesas com filtros em chips e tabela mais curta | Vendas, Despesas | Feito e conferido |
| 08 | Painel com "Precisa de atenção" e detalhes recolhidos | Painel | Feito e conferido |
| 09 | Ícones em SVG no lugar de emoji | Menu, tabelas, cards | Feito e conferido |
| 10 | Tempo de impressão em horas e minutos | Calculadora | Feito e conferido |
| 11 | Escala de texto, foco do teclado, janela estreita | Geral | Feito e conferido |
| 12 | Foto do produto (IndexedDB + API no servidor de casa) | Produtos, Vendas | Feito; parte sem teste (ver abaixo) |
| — | Correções encontradas no caminho | Várias | Feito |

---

## 01. Calculadora em 2 colunas

**Antes:** a 1440px a tela virava 3 colunas (campos, preço + gráfico, anatomia
+ botões). Os botões Copiar e Salvar ficavam no canto oposto aos campos.

**Agora:**
- Esquerda: título "Orçamento" com botão **Limpar**, nome da peça, e três seções
  sem moldura (separadas por um fio): **Peça** (tempo, impressora, filamentos),
  **Margem de lucro**, **Quantidade e perdas**.
- Direita: um card só, fixo ao rolar (`position: sticky`): preço por peça, lote,
  botões **Copiar orçamento** e **Salvar como produto** logo abaixo do preço,
  4 números (Custo, Lucro, Tempo, Filamento) e "De onde vem o preço".
- O botão "↺ Novo orçamento" saiu da barra lateral e virou o "Limpar" (Alt+R
  continua funcionando).
- "Preço marketeiro" virou a caixa "Arredondar para preço de vitrine (ex: R$ 44,90)".
- Abaixo de 1100px de largura, a calculadora passa a uma coluna.

**Arquivos:** `index.html` (seção `view-calc`), `css/layout.css` (`.dashboard`,
`.panel-results`), `css/calc.css` (reescrito), `js/ui/result.js`, `js/ui/core.js`
(lista de elementos em `cacheElements`).

**Conferir:** preencher 8 h 30 min, 113 g de PLA. O preço aparece à direita e
atualiza enquanto digita; Copiar e Salvar ficam logo abaixo do preço.

## 02. Margem de lucro com 1 controle

**Antes:** campo numérico + slider + chips + termômetro de 4 cores, e mais um
slider amarelo para risco de falha.

**Agora:**
- Chips 50%, 75%, 100%, 200% e **Outro…**, que abre o campo `#markupNumber`.
- Selo de uma palavra ao lado do título: Baixa (<30), Moderada (<80),
  Saudável (<150), Premium (150+). Mesma faixa de antes.
- Dica embaixo: "Para cada R$ 1,00 de custo, você ganha R$ X".
- Risco de falha virou o campo "Perda por falha" com `%`, sem slider.
- Saíram `#markupSlider`, `#markupThermo*`, `#taxaFalhaSlider`.

**Arquivos:** `index.html`, `js/ui/calc.js` (`syncMarkup`, `bindMarkupControls`,
`syncTaxaFalha`), `css/calc.css`, `css/operacao.css` (selo `.selo-premium`).

**Conferir:** clicar "Outro…", digitar 120: o "Outro…" fica aceso, nenhum chip
de valor aceso, lucro recalcula. Clicar um chip fecha o campo livre. A margem
salva continua sendo lida em `js/ui/settings.js` (`applySaved`).

## 03. Composição do preço sem Chart.js

**Antes:** "Composição do custo" (rosca Chart.js) e "Anatomia do custo" (lista)
mostravam a mesma informação em dois cards. Chart.js vinha de CDN e só ficava
offline depois da primeira visita com internet.

**Agora:**
- Um bloco "De onde vem o preço": barra empilhada (`#composicaoBarra`, só
  `div` + `flex-grow`) com Filamento, Energia, Depreciação, Mão de obra e
  extras, e Seu lucro. Cores das variáveis `--chart-*` de `themes.css`.
- Lista embaixo com cada filamento, energia, depreciação, mão de obra,
  embalagem, extras e reserva para falhas (só os que têm valor), depois
  "Custo total" e "Seu lucro".
- Removidos: `<script>` do Chart.js no `<head>`, o arquivo `js/chart.js`, a
  linha dele no `sw.js` e a chamada `CostChart` em `core.js`.
- A barrinha "custo × lucro" debaixo do preço também saiu (a barra nova cobre isso).

**Arquivos:** `index.html`, `js/ui/result.js` (`renderComposicao`), `css/calc.css`,
`js/chart.js` (apagado), `sw.js`, `js/ui/core.js`.

## 04. Estoque e Impressoras: ler primeiro, editar quando quiser

**Antes:** cada rolo era um formulário aberto com 8 campos; cada impressora,
3 campos soltos. Gravava a cada tecla.

**Agora:**
- Rolo: cartão `.item-card` com nome, "material · cor · marca", **peso restante
  em destaque**, selo (ok, estoque baixo, esgotado ou "acaba em ~N dias"),
  barra de estoque e uma linha de detalhe (peso inicial, R$/kg, usados, data).
- Impressora: cartão com Consumo, Valor de compra, Vida útil e Depreciação por hora.
- Botão **Editar** abre uma janela nova (`#dlgRolo`, `#dlgImpressora`). O
  **Excluir** fica dentro da janela, à esquerda (`.dlg-excluir`), longe do Salvar.
- "Adicionar" abre a mesma janela vazia em vez de criar um item "Novo rolo".
- O resumo do Estoque passou a contar como "precisam de atenção" também os
  rolos que acabam dentro do prazo de aviso.

**Arquivos:** `index.html` (duas janelas novas), `js/ui/rolos.js`,
`js/ui/printers.js`, `css/operacao.css` (`.item-card*`, `.rolo-qtd`), `css/lists.css`.

## 05. Uma largura só por tela

**Antes:** cabeçalho 900px, resumo 1200px, tabela 1400px. O botão principal
terminava no meio da tela.

**Agora:** `.view` tem `max-width` baseado em `--largura-tela: 1280px`
(`css/base.css`), e os `max-width` soltos de `operacao.css` e `lists.css` saíram.

## 06. Campos de data e "NaN kg"

- `input[type="date"]` agora é estilizado junto com text/number/select
  (`css/components.css`). Antes ficava branco nos temas escuros.
- `color-scheme: dark|light` por tema no fim de `css/themes.css`, para o
  calendário nativo e as barras de rolagem seguirem o tema. Nenhuma cor nova.
- Resumo de Vendas mostrava "NaN kg": somava `ind.pesoPessoal`, que não existe.
  Agora usa `ind.pesoTotal` (`js/ui/vendas.js`).

## 07. Vendas e Despesas: filtros em chips, tabela mais curta

**Agora:**
- Faixa `.barra-filtros` com chips de período: Este mês, Mês passado, Este ano,
  Tudo, **Outro período** (só este mostra os campos De/Até).
- Vendas tem também chips Todas, Só vendas, Uso pessoal, **A receber**
  (vendas não pagas). Saíram os selects de Tipo e Pagamento.
- Despesas mantém o select de Categoria, ao lado dos chips.
- Vendas: de 12 para 9 colunas. Tipo virou selo "uso pessoal" junto do nome;
  Filamento e Peso viraram a linha `.sub` debaixo do produto, com miniatura da foto.
- Despesas: Fornecedor virou linha `.sub` debaixo da descrição (8 → 7 colunas).
- Editar e excluir viraram ícones SVG.
- A lógica de período é uma só, em `js/ui/core.js`: `UI.ligarPeriodo()`,
  `UI.isoLocal()` (data no fuso local; antes usava `toISOString`, em UTC).

**Arquivos:** `index.html`, `js/ui/core.js`, `js/ui/vendas.js`,
`js/ui/despesas.js`, `css/operacao.css`.

## 08. Painel com prioridade clara

**Agora:**
- Período só pelos chips (os campos De/Até aparecem em "Outro período").
- Cada número grande mostra "▲ 18% vs período anterior" (usa `Negocio.comparativo`).
- `.painel-principal`: "Resultado do período" + card novo **Precisa de atenção**,
  que junta rolos acabando/baixos/esgotados e vendas não pagas (de qualquer data).
- O resto fica em três `<details>` recolhidos: Produtos e categorias;
  Comparativo, conferência e uso pessoal; Resumo mensal.
- Corrigido "−R$ 0,00" na conta do período.

**Arquivos:** `index.html` (seção `view-painel`), `js/ui/painel.js`
(`destaques`, `atencao`), `css/operacao.css`.

## 09. Ícones em SVG

- Menu lateral e tela "Mais": SVG inline de traço reto (`.nav-icon`), herdam a cor.
- Item ativo do menu: fundo suave (primary a 16%) em vez de bloco roxo cheio.
- Tabelas e botões: `UI.icone("editar" | "excluir" | "fechar" | "foto")` em
  `js/ui/core.js`, com a classe `.icone`.
- Emoji removido dos títulos de card da tela Ajustes e dos botões de backup.
  O emoji do texto copiado para o WhatsApp (🧾) foi mantido de propósito.

## 10. Tempo em horas e minutos

- Dois campos, `#tempoHoras` e `#tempoMinutos`, no lugar de `#tempoImpressao`
  ("8,30"). Minutos acima de 59 viram horas ao sair do campo.
- Os campos de filamento ganharam a unidade dentro (`.input-unidade`: g e R$/kg),
  e o cabeçalho de colunas saiu.

**Arquivos:** `index.html`, `js/ui/calc.js` (`lerTempo`, `tempoHint`),
`js/ui/material-rows.js`, `css/components.css`.

## 11. Escala de texto, foco e janela estreita

- Seis tamanhos em `css/base.css`: `--fs-xs` 12, `--fs-sm` 13, `--fs-md` 14,
  `--fs-lg` 17, `--fs-xl` 22, `--fs-hero` 40. Os tamanhos soltos de
  `operacao.css` e `lists.css` foram trocados por essas variáveis.
- `:focus-visible` com contorno na cor primária; `prefers-reduced-motion`.
- `[hidden] { display: none !important; }` (sem isso, elementos com
  `display:flex` ignoravam o `hidden`).
- Saiu o `min-width: 1100px` do `body`: com o navegador em meia tela não há
  mais rolagem para o lado.
- Aviso curto global (`.toast`, id `copyFeedback`): `UI.flash()` agora aparece
  em qualquer tela. Antes só aparecia dentro da calculadora.

## 12. Foto do produto

Decisão tomada: **fotos separadas** (opção B). Não guardar em base64 dentro do
produto, porque o `localStorage` tem uns 5 MB para o app inteiro.

**Como funciona:**
- Na janela de produto: clicar, arrastar o arquivo ou colar com Ctrl+V.
  "Trocar foto" e "Remover". A foto é opcional.
- O navegador reduz para 600 px no lado maior e converte para WebP (JPEG onde
  não houver WebP), em `prepararFoto()` de `js/ui/produtos.js`.
- O produto guarda só `fotoId`. Foto não se edita: trocar gera um código novo
  e apaga o antigo.
- Miniatura na tabela de Produtos, na tabela de Vendas e ao lado do produto na
  janela de registrar venda. Clicar abre a foto grande (`#dlgFoto`).
- Excluir o produto apaga a foto.

**Dados (`js/storage.js`, objeto `Storage.fotos`):**
- IndexedDB `calculaAI_fotos`, loja `fotos`, registro `{ id, blob, tipo, enviada }`.
- `salvar`, `apagar`, `url`, `urlPronta`, `sincronizar`, `exportar`, `importar`.
- Exclusões feitas sem servidor ficam na fila `calculaAI_fotosApagar` e saem depois.
- `Storage.sincronizar()` chama `Fotos.sincronizar()`: sobe as que faltam,
  apaga as da fila e baixa as dos produtos que este aparelho ainda não tem.
- Backup `.json` passa a ter `version: 2` e o campo `fotos` (data URLs).
  `downloadExport` e `importAll` ficaram assíncronos (`js/ui/settings.js` ajustado).
  Backups antigos, sem fotos, continuam valendo.

**Servidor (`servidor/api/main.py`):**
- Tabela nova `fotos (id, tipo, dados blob, atualizado_em)`, criada sozinha.
- `GET /api/foto/{id}` (com `Cache-Control: immutable`), `PUT /api/foto/{id}`
  (corpo cru, `Content-Type` WebP/JPEG/PNG, até 2 MB), `DELETE /api/foto/{id}`.
- Código da foto validado com `^[A-Za-z0-9_-]{1,64}$`.
- **Para valer no servidor de casa:** levar o branch para lá e rodar
  `/opt/calcula-ai/atualizar.sh` uma vez (ver `servidor/LEIAME.md`).

**`sw.js`:** `VERSAO` subiu para `calcula-ai-v3`, e as chamadas para `/api/`
deixaram de passar pelo cache. Antes o service worker podia devolver um
`/api/estado` antigo e a sincronização ler dados velhos.

---

## Correções encontradas no caminho

- "NaN kg" no resumo de Vendas (item 06).
- Campos de data brancos no tema escuro (item 06).
- Com o arredondamento de vitrine ligado, o "Lucro" mostrava o lucro do preço
  sem arredondar. Agora usa `r.lucroFinal`, que bate com o preço na tela.
- Service worker guardava respostas da API em cache (item 12).
- "−R$ 0,00" no Painel (item 08).
- Quilos com ponto ("1.89 kg") viraram vírgula ("1,89 kg") em Vendas, Estoque e Painel.
- Avisos de `UI.flash()` invisíveis fora da calculadora (item 11).

## Documentação atualizada

- `CLAUDE.md`: sem dependência externa; Chart.js saiu da tabela; foto e
  `Storage.fotos` entraram; arquivo novo também vai na lista do `sw.js`.
- `docs/DESIGN.md`: componentes novos (`.input-unidade`, `.item-card`,
  `.barra-filtros`, `.toast`, `UI.icone`, `UI.ligarPeriodo`…) e a escala de texto.
- `servidor/LEIAME.md`: rotas de foto e o passo do `atualizar.sh`.

---

## O que foi testado

- Navegador a 1440×900 e a 1000×800, temas Dracula e Minimal (claro): todas as
  telas, criar produto com foto, ver a foto grande, registrar venda pendente,
  "Precisa de atenção" no Painel, janela Editar rolo. Conferência rápida a
  375×812 (celular), sem rolagem lateral.
- API com `fastapi.testclient` num banco temporário: gravar, ler, apagar, tipo
  errado (415), vazia (400), grande demais (413), código inválido (400),
  inexistente (404), e as coleções continuam funcionando.
- Caminho completo com site + API na mesma porta: a foto subiu para o servidor;
  depois de apagar o IndexedDB do navegador, ela voltou do servidor.

## O que não foi testado

- Exportar e importar backup com fotos (o navegador de teste não baixa arquivos).
- Excluir um produto com foto e conferir que ela some do servidor.
- O servidor de casa de verdade, depois do `atualizar.sh`.
- Os outros 6 temas (Nord, Tokyo, Gruvbox, Catppuccin, Ocean, Solarized):
  as cores vêm todas das variáveis, mas não foram olhados um a um.
- Celular a fundo: o foco foi o PC. O `mobile.css` recebeu só o necessário
  para as peças novas não quebrarem.

## Próximos passos sugeridos

1. Revisar o diff e fazer o commit no branch.
2. Testar os pontos da lista acima, principalmente o backup com fotos.
3. Abrir o PR para `main`.
4. No servidor de casa: atualizar o clone e rodar `atualizar.sh`.
