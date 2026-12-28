# Calcula.AI

> **Trabalho de design?** Comece por [`docs/DESIGN.md`](docs/DESIGN.md): temas,
> tokens, componentes que já existem, a marca e o comportamento no celular.

Calculadora de custos e precificação para impressão 3D. HTML, CSS e JavaScript puros,
sem build, sem framework e sem dependência externa. Tudo roda no navegador: os dados
moram no `localStorage` e as fotos dos produtos no IndexedDB, e os dois sobem para o
servidor de casa quando ele está ao alcance.

## Onde mexer

Abra só o arquivo da linha correspondente — cada um é autossuficiente.

| Se a tarefa é sobre | Abra |
| --- | --- |
| Fórmula de custo, preço, lote, formatação de moeda | `js/calculator.js` (puro, sem DOM) |
| Estoque de rolo, lucro da venda, indicadores do painel | `js/negocio.js` (puro, sem DOM) |
| Salvar, ler, exportar e importar dados (e as fotos, `Storage.fotos`), conversar com o servidor | `js/storage.js` |
| Juntar o que dois aparelhos mudaram | `js/sincronia.js` (puro, sem DOM) |
| Catálogo de temas e troca de tema | `js/theme.js` + `css/themes.css` |
| Cache de elementos, navegação, `UI.recalc()`, ícones, atalhos de período | `js/ui/core.js` |
| Tela Calculadora: tempo, markup, risco, quantidade, lote | `js/ui/calc.js` |
| Painel de resultados, composição do preço, copiar orçamento | `js/ui/result.js` |
| Filamentos usados na peça (linhas multi-material) | `js/ui/material-rows.js` |
| Tela Impressoras | `js/ui/printers.js` |
| Tela Estoque (rolos de filamento) | `js/ui/rolos.js` |
| Tela Produtos e a foto do produto (reduzir, mostrar, trocar) | `js/ui/produtos.js` |
| Tela Vendas e impressões | `js/ui/vendas.js` |
| Tela Despesas | `js/ui/despesas.js` |
| Tela Painel (fechamento do período) | `js/ui/painel.js` |
| Tela Ajustes e backup `.json` | `js/ui/settings.js` |
| Marcação de todas as telas e as janelas de cadastro | `index.html` |
| Barra lateral, marca e área de conteúdo | `css/layout.css` |
| Cards, formulários e botões | `css/components.css` |
| Visual da calculadora e do painel de resultados | `css/calc.css` |
| Visual das telas de lista e de ajustes | `css/lists.css` |
| Tabelas, selos, barras de estoque, janelas e painel | `css/operacao.css` |
| Tudo que muda no celular | `css/mobile.css` |
| API, publicação e backup do servidor de casa | `servidor/` (comece pelo `LEIAME.md`) |
| Cópia do backup para o PC | `pc/copiar_backup.py` |
| Testes das regras e da API | `testes/` |

## Regras da casa

- **Sem build.** Arquivo novo precisa ser declarado no `index.html` como `<script defer>` ou
  `<link>`, e a **ordem importa**: o CSS segue a cascata original e os módulos de `ui/`
  dependem de `ui/core.js` ter rodado antes. Arquivo novo também entra na lista do `sw.js`
  (e a `VERSAO` de lá sobe), senão o app instalado não o recebe.
- **Os módulos de `ui/` conversam só pela fachada `UI`.** Nenhum deles chama função interna
  de outro. Para recalcular, `UI.recalc()`. Para trocar de tela, `UI.showView()`. Para avisar
  a pessoa, `UI.flash()`.
- **Cor sempre por variável** de `css/themes.css` (`var(--primary)`, `var(--text)`…). Hex solto
  no CSS quebra sete dos oito temas.
- **Regra de negócio não mora na interface.** Conta nova entra em `js/calculator.js`, que não
  toca no DOM e é o que um dia vira endpoint.
- **Grave só o item mexido.** `Storage.salvarItem(colecao, id, campos, antes)` e
  `Storage.removerItem(colecao, id)` partem do que está gravado agora. Regravar a lista
  inteira que a tela tem na memória apaga o que outra aba ou outro aparelho lançou.
- **Mexeu em regra ou na API, rode os testes.** `python testes/test_api.py` para a API e
  `testes/index.html` no navegador para custo, saldo e sincronização. Para ver o app com um
  banco descartável, `python testes/servidor_local.py`.
- **Banco muda só por migração** numerada em `servidor/migracoes/`, com ida e volta.
- **Texto em português do Brasil**, direto, sem jargão técnico na tela.
- A marca está em `docs/marca/`, em SVG com `currentColor`, e o traço do `.AI` usa
  `var(--primary)`.

## Para onde isso vai

A ideia é migrar o back para FastAPI e o front para Ionic. A separação atual já prepara
o caminho: `js/calculator.js` é lógica pura e vira serviço do back; `js/storage.js` é a
única porta de dados e vira o cliente HTTP; cada arquivo de `js/ui/` corresponde a uma
tela e vira um componente. Mexa em uma seção por vez.
