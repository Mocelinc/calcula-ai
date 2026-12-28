# Calcula.AI — mapa visual

Documento de entrada para trabalho de **design**. Diz como a interface está
hoje e **qual arquivo abrir** para cada coisa, para ninguém precisar varrer o
projeto inteiro.

Para a parte de lógica e arquitetura, veja o [`CLAUDE.md`](../CLAUDE.md) na
raiz. Este aqui é só a aparência.

---

## O que é o produto

Calculadora de custos e precificação para impressão 3D, que virou também o
controle da operação: estoque de filamento, produtos, vendas e despesas.
Quem usa é um dono de impressora pequeno, no PC e no celular, muitas vezes
no meio da oficina. Tudo em **português do Brasil**, direto, sem jargão.

HTML, CSS e JavaScript puros. **Sem build, sem framework, sem pré-processador.**
Arquivo novo precisa ser declarado no `index.html`, e a ordem importa.

---

## A regra que manda em tudo: 8 temas

Nenhuma cor é escrita direto no CSS. **Toda cor sai de uma variável** definida
em `css/themes.css`, e cada tema redefine o mesmo conjunto. Hex solto quebra
sete dos oito temas. A única exceção é o preto transparente que escurece a
página atrás das janelas.

| Temas escuros | Temas claros |
| --- | --- |
| `dark-dracula` (padrão), `dark-nord`, `dark-tokyo`, `dark-gruvbox`, `dark-catppuccin` | `light-minimal`, `light-ocean`, `light-solarized` |

A troca acontece pelo atributo `data-theme` na tag `<html>`.

### As 16 variáveis

```
--bg              fundo da página
--bg-alt          fundo da barra lateral e de cabeçalhos de tabela
--surface         fundo de card, tabela, janela
--surface-alt     fundo de destaque dentro de um card
--border          todas as bordas e divisórias
--text            texto principal
--text-muted      texto secundário, rótulo, dica
--primary         cor de ação: botão principal, item ativo, barra
--primary-hover   o mesmo, no hover
--primary-contrast texto sobre fundo primary
--accent          realce secundário
--success         verde: lucro, estoque ok, pago
--warning         amarelo: atenção, estoque baixo, parcial
--danger          vermelho: prejuízo, excluir, esgotado
--info            azul: informação neutra
--shadow          sombra pronta para janelas
```

**Semântica importa:** `--success`, `--warning` e `--danger` são estado, não
decoração. Nunca use `--danger` só porque "ficou bonito em vermelho".

---

## Onde mexer

| Para mudar | Abra | Linhas (cerca de) |
| --- | --- | --- |
| Paletas dos 8 temas | `css/themes.css` | 180 |
| Reset, corpo da página, escala de texto e cantos | `css/base.css` | 55 |
| Barra lateral, marca, seletor de tema, área de conteúdo | `css/layout.css` | 200 |
| Card, botão, campo de formulário, dica, ícone, aviso curto | `css/components.css` | 190 |
| Tela da calculadora e painel de resultados | `css/calc.css` | 190 |
| Grade das telas de lista (estoque e impressoras) e de ajustes | `css/lists.css` | 65 |
| Tabelas, selos, cartões, filtros, fotos, janelas, painel | `css/operacao.css` | 435 |
| Ajustes finos que precisam vir por último | `css/utils.css` | 60 |
| **Tudo que muda no celular** | `css/mobile.css` | 160 |
| Marcação de todas as telas | `index.html` | 945 |

A ordem de carregamento no `index.html` é a da tabela, de cima para baixo.
Mudar a ordem quebra a cascata.

---

## As nove telas

| Tela | `id` da seção | O que mostra |
| --- | --- | --- |
| Painel | `view-painel` | Fechamento do período: faturamento, despesas, resultado |
| Calculadora | `view-calc` | Duas colunas: entradas à esquerda, resultado à direita |
| Vendas | `view-vendas` | Tabela de impressões, com filtros e faixa de resumo |
| Estoque | `view-filaments` | Um cartão por rolo, só de leitura, com barra de nível. Abrir mostra o extrato |
| Despesas | `view-despesas` | Tabela de gastos, com filtro de período e de categoria |
| Para confirmar | `view-calculos` | Peças fatiadas no PC, esperando resposta. Some do menu quando não há nenhuma |
| Produtos | `view-produtos` | Tabela de produtos com preço, custo e margem |
| Impressoras | `view-printers` | Um cartão por máquina, só de leitura; editar abre a janela |
| Ajustes | `view-settings` | Grade de cards de configuração |
| Mais | `view-mais` | Só no celular: atalhos para os cadastros |

Só uma fica visível por vez; as outras levam `hidden`.

---

## Componentes que já existem

Antes de criar qualquer coisa, procure aqui — provavelmente já tem.

**Estrutura** · `.card` `.view-header` `.field` `.field-row` (`.two-col`,
`.three-col`) `.hint` `.divider` `.subheading`

**Ações** · `.btn` com as variações `.btn-primary` `.btn-secondary`
`.btn-ghost` `.btn-danger` `.btn-icon` `.btn-sm` `.btn-block` · `.chip` e
`.chip-row` (`.chip-outro` para o "Outro…") · `.toast` (aviso curto, via
`UI.flash()`, aparece em qualquer tela e aceita um botão, como "Desfazer")

**Campos** · `.input-unidade` (campo com a unidade dentro: g, R$/kg, %, h,
min) · `.check` (caixa de marcar) · `.stepper` (quantidade)

**Ícones** · SVG de traço reto, nunca emoji. No menu, `.nav-icon` inline no
`index.html`; em tabelas e botões, `UI.icone("editar" | "excluir" | "fechar" |
"foto" |
"desfazer")`, que devolve o SVG com a classe `.icone`. Herdam a cor do texto.

**Dados** · `.tabela` dentro de `.tabela-wrap` (rolagem lateral própria) ·
`.resumo-linha` com `.resumo-item` (faixa de números no topo) · `.vazio`
(estado sem dados) · coluna numérica com a classe `.num` · informação
secundária numa linha `.sub` dentro da célula, em vez de coluna própria ·
`.celula-produto` com `.miniatura` (foto do produto)

**Filtros** · `.barra-filtros` com chips de período (`data-periodo`) e
`.periodo-livre` (De/Até, só no "Outro período"). Ligue com
`UI.ligarPeriodo()` — é o mesmo em Painel, Vendas e Despesas.

**Estado** · `.selo` nas variações `-ok` `-baixo` `-esgotado` `-venda`
`-pessoal` `-pago` `-pendente` `-parcial` `-premium` · `.barra-estoque` com
`.barra-estoque-fill` e `.nivel-ok|baixo|esgotado`

**Cartões de leitura** · `.item-card` com `.item-card-topo`,
`.item-card-numeros` e `.item-card-detalhe` (Estoque e Impressoras). Mostram;
editar abre a janela.

**Painel** · `.painel-destaques` com `.destaque` (número grande) ·
`.painel-principal` (resultado + "Precisa de atenção") · `.painel-detalhe`
(`<details>` recolhido) · `.painel-grade` · `.linha-conta` · `.barras`

**Janelas** · `.dlg` + `.dlg-form` + `.dlg-acoes` — usa o `<dialog>` nativo,
sem biblioteca. Botão de excluir dentro da janela leva `.dlg-excluir` (fica à
esquerda, longe do Salvar) · `.dlg-foto` (foto grande) · `.foto-campo`

**Calculadora** · `.secao` (agrupa por espaço e um fio, sem caixa) ·
`.price-hero` · `.result-acoes` · `.result-stats` · `.composicao-barra`
(barra empilhada em CSS, cores `--chart-*`) · `.breakdown-list` ·
`.material-row`

**Borda, fundo e sombra** · borda e fundo só para o que é objeto próprio
(card, tabela). `--shadow` só no que flutua: janelas, menu de temas, aviso.

---

## Tipografia

Hoje é **só a fonte do sistema**, sem nenhuma fonte externa:

```css
font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif;
```

Seis tamanhos para o app inteiro, como variáveis em `css/base.css` (tamanho
não é cor, então não mora em `themes.css`):

| Variável | Tamanho | Uso |
| --- | --- | --- |
| `--fs-xs` | 12px | rótulo, dica, selo |
| `--fs-sm` | 13px | tabela, texto secundário |
| `--fs-md` | 14px | corpo, campo, botão |
| `--fs-lg` | 17px | título de seção |
| `--fs-xl` | 22px | título de tela, destaque |
| `--fs-hero` | 40px | o preço |

Nada de texto de leitura abaixo de 12px. Só dois rótulos curtos ficam menores:
o nome das abas do celular (10px) e o título dos grupos no menu de temas (11px).
No celular os campos sobem para 16px (abaixo disso o iPhone dá zoom sozinho ao
tocar no campo), e o preço, o título da tela e os números do resumo encolhem um
pouco, em `css/mobile.css`. Números em coluna usam
`font-variant-numeric: tabular-nums`. Foco do teclado sempre visível
(`:focus-visible`, em `base.css`).

**Se for trocar a fonte:** lembre que o site precisa **funcionar sem
internet** — o app é instalável e roda offline. Fonte externa só com fallback
de verdade, ou baixada junto com o projeto.

---

## A marca

Arquivos em [`docs/marca/`](marca/), todos em SVG:

| Arquivo | Uso |
| --- | --- |
| `calcula-ai-horizontal.svg` | principal, cabeçalho |
| `calcula-ai-empilhada.svg` | espaço estreito e alto |
| `calcula-ai-word.svg` | só o nome, sem o símbolo |
| `calcula-ai-simbolo.svg` | símbolo sozinho, avatar |
| `calcula-ai-icone.svg` | traço grosso, 16 a 64 px |
| `calcula-ai-favicon.svg` | cor fixa, para a aba |
| `calcula-ai-claro.svg` / `-escuro.svg` | cor fixa, para fundo escuro/claro |
| `calcula-ai-forte.svg` | traço grosso, para gravar em peça 3D |

**Como ela se comporta:** a marca da barra lateral está escrita direto no
`index.html`. O desenho herda a cor do texto; o losango e o `.AI` são um segundo
caminho, pintado com `--primary` em `css/layout.css`. Por isso ela acompanha os
8 temas sem ter 8 versões. Os arquivos soltos usam `currentColor` numa cor só,
menos os três de cor fixa.

O desenho é geométrico: lados retos, cantos cortados a 45 graus, traço de
espessura constante, nenhuma curva. Qualquer elemento gráfico novo que quiser
conversar com ela deve seguir essa regra.

---

## Celular

Ponto de corte em **820px**. Tudo que muda está em `css/mobile.css`, dentro de
media queries — **no desktop esse arquivo não faz absolutamente nada**. Um
segundo corte, em 400px, só aperta a marca e os espaços em telas bem estreitas.

No computador, com a janela em até 1100px, a calculadora e o topo do Painel
passam a uma coluna. Isso fica em `css/layout.css` e `css/operacao.css`.

O que acontece abaixo de 820px:

- a barra lateral vira **cabeçalho** no topo (marca e seletor de tema);
- a navegação vira **abas fixas embaixo**, na altura do polegar, com 5 itens:
  Painel, Calculadora, Vendas, Estoque e Mais;
- os itens marcados com `.nav-secundario` somem das abas e aparecem na tela Mais;
- calculadora, formulários, ajustes e topo do Painel passam a uma coluna; as
  faixas de números (`.resumo-linha` e `.result-stats`) ficam em duas;
- campos ganham 42px de altura e 16px de fonte;
- janelas (`.dlg`) abrem como gaveta, coladas na base.

O corpo **nunca** pode rolar na horizontal. Teste conferindo que
`document.body.scrollWidth` é igual a `window.innerWidth`.

---

## Como ver o resultado

```sh
# na pasta do projeto
python -m http.server 8080
```

Depois abra `http://127.0.0.1:8080/`. Para testar celular, use a emulação de
375x812 do navegador.

O app guarda os dados no `localStorage`, com o prefixo `calculaAI_`, e as fotos
dos produtos no IndexedDB, no banco `calculaAI_fotos`. Para começar do zero numa
tela limpa, apague os dados do site no navegador e recarregue. Se houver dados
seus ali, exporte o backup em Ajustes antes.

---

## Limites que não se negociam

1. **Cor só por variável.** Nunca hex solto fora de `css/themes.css`.
2. **Sem build.** Nada de Sass, Tailwind ou pacote npm.
3. **Tem que funcionar offline.** O app é instalável; recurso externo que
   não carrega sem internet quebra o uso na oficina.
4. **Dedo antes do mouse.** O celular é onde o orçamento é feito na frente
   do cliente. Alvo de toque nunca abaixo de 42px.
5. **Texto em português do Brasil**, na voz de quem explica, não na de quem
   documenta sistema.
6. **Arquivo novo entra no `index.html`** na posição certa da cascata, e também
   na lista do `sw.js`, subindo a `VERSAO` de lá. Sem isso, o app instalado não
   recebe a mudança.
