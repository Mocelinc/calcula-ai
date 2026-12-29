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
| Fórmula de custo e preço da peça | `js/modulos/calculadora/regras.js` |
| Tela Calculadora: o que se digita (tempo, margem, lote) | `js/modulos/calculadora/entrada.js` |
| Tela Calculadora: filamentos da peça (várias cores) | `js/modulos/calculadora/materiais.js` |
| Tela Calculadora: resultado, composição, copiar orçamento | `js/modulos/calculadora/resultado.js` |
| Saldo do rolo, custo por grama, aviso de término, o que comprar | `js/modulos/filamentos/regras.js` |
| Tela Estoque (rolos de filamento) | `js/modulos/filamentos/tela.js` |
| Janela do rolo: extrato, balança, compra, "acabou", etiqueta | `js/modulos/filamentos/ficha.js` |
| Desenho do QR, da etiqueta do rolo e da placa do Criar | `js/modulos/filamentos/qr.js` |
| Custo, lucro e gramas de um registro de impressão | `js/modulos/impressoes/regras.js` |
| Tela Vendas e impressões, desfazer um registro | `js/modulos/impressoes/tela.js` |
| Botão "Imprimi" do produto, com a falha | `js/modulos/impressoes/imprimi.js` |
| Botão "Vendi": vender um lote pronto, inteiro ou em partes | `js/modulos/impressoes/vender.js` |
| Situação do pedido, fila, entrega, pagamento, texto do orçamento | `js/modulos/pedidos/regras.js` |
| Tela Pedidos e a fila de impressão | `js/modulos/pedidos/tela.js` |
| Janelas do pedido: criar, acompanhar, receber, entregar | `js/modulos/pedidos/ficha.js` |
| Clientes | `js/modulos/pedidos/clientes.js` |
| Tela Hoje | `js/modulos/hoje/tela.js` |
| Tela Produtos e a foto do produto (reduzir, mostrar, trocar) | `js/modulos/produtos/tela.js` |
| Peças fatiadas: somar mesas, sugerir rolo, preparar a conta | `js/modulos/calculos/regras.js` |
| Tela Para confirmar (cadastrar, ligar a um produto ou descartar) | `js/modulos/calculos/tela.js` |
| Quando perguntar de novo sobre uma peça fatiada | `servidor/api/calculos.py` |
| Lucro, caixa, comparação, resumo mensal, lucro por hora e taxa de falha | `js/modulos/resultados/regras.js` |
| O que já foi recebido de uma venda (uma função só, `Impressoes.recebidoDe`) | `js/modulos/impressoes/regras.js` |
| Exportar em CSV | `js/modulos/resultados/csv.js` |
| Tela Painel (fechamento do período) | `js/modulos/resultados/painel.js` |
| Tela Despesas | `js/modulos/resultados/despesas.js` |
| Tela Criar: lista de nomes, prévia, baixar e fazer pedido | `js/modulos/criar/tela.js` |
| Formatos do Criar (placa de carro, redondo, carimbos, placas com QR), o que cada um pergunta, e a imagem que vira logo | `js/modulos/criar/modelos.js` |
| Chaveiro que acompanha o desenho, as fontes e as letras em milímetros | `js/modulos/criar/chaveiro.js` |
| Limite de letra fina, medidas aceitas, nome dos arquivos e o texto do QR (Pix, Wi-Fi, link) | `js/modulos/criar/regras.js` |
| Peças que vão para a mesa: vão da tag NFC, cabo do carimbo, pé da placa | `js/modulos/criar/montagem.js` |
| Do desenho à malha: contorno, furo, triângulos e medir o traço | `js/modulos/criar/forma.js` |
| Escrever o `.3mf` de duas cores e o `.zip` | `js/modulos/criar/arquivo.js` |
| Tela Ajustes e backup `.json` | `js/modulos/ajustes/tela.js` |
| Tela Impressoras | `js/modulos/ajustes/impressoras.js` |
| Margem, quantidade e filtro de período | `js/base/contas.js` |
| Moeda, gramas, quilos, datas e plural na tela | `js/base/formato.js` |
| Salvar, ler, exportar e importar dados (e as fotos, `Storage.fotos`), conversar com o servidor | `js/base/storage.js` |
| Juntar o que dois aparelhos mudaram | `js/base/sincronia.js` |
| Catálogo de temas e troca de tema | `js/base/theme.js` + `css/themes.css` |
| Cache de elementos, navegação, `UI.recalc()`, ícones, atalhos de período | `js/base/ui.js` |
| Marcação de todas as telas e as janelas de cadastro | `index.html` |
| Barra lateral, marca e área de conteúdo | `css/layout.css` |
| Cards, formulários e botões | `css/components.css` |
| Visual da calculadora e do painel de resultados | `css/calc.css` |
| Visual das telas de lista e de ajustes | `css/lists.css` |
| Tabelas, selos, barras de estoque, janelas e painel | `css/operacao.css` |
| Visual da tela Criar | `css/criar.css` |
| Tudo que muda no celular | `css/mobile.css` |
| API, publicação e backup do servidor de casa | `servidor/` (comece pelo `LEIAME.md`) |
| Cópia do backup para o PC | `pc/copiar_backup.py` |
| Programa do PC que calcula a peça salva no Bambu, e o instalador dele | `pc/enviar.py`, `pc/instalar_enviar.py` |
| Testes das regras e da API | `testes/` |

## Regras da casa

- **Sem build.** Arquivo novo precisa ser declarado no `index.html` como `<script defer>` ou
  `<link>`, e a **ordem importa**: o CSS segue a cascata original e as telas dependem de
  `js/base/ui.js` ter rodado antes. Arquivo novo também entra na lista do `sw.js`
  (e a `VERSAO` de lá sobe), senão o app instalado não o recebe.
- **As telas conversam só pela fachada `UI`.** Nenhum deles chama função interna
  de outro. Para recalcular, `UI.recalc()`. Para trocar de tela, `UI.showView()`. Para avisar
  a pessoa, `UI.flash()`.
- **Cor sempre por variável** de `css/themes.css` (`var(--primary)`, `var(--text)`…). Hex solto
  no CSS quebra sete dos oito temas.
- **Regra de negócio não mora na tela.** Cada assunto tem o seu `regras.js`, puro: sem DOM e sem
  storage. Conta nova entra lá, e a tela só mostra o resultado. Se dois assuntos precisam da
  mesma conta, ela vai para `js/base/contas.js`; se é jeito de mostrar, `js/base/formato.js`.
- **Grave só o item mexido.** `Storage.salvarItem(colecao, id, campos, antes)` e
  `Storage.removerItem(colecao, id)` partem do que está gravado agora. Regravar a lista
  inteira que a tela tem na memória apaga o que outra aba ou outro aparelho lançou.
- **Nada vira produto sozinho.** Peça fatiada é só um cálculo até a pessoa dizer que sim, e
  descartar apaga de verdade. Preço de venda nunca muda sem ela.
- **Situação de pedido é conta, não campo.** Só "orçamento", "aprovado" e "cancelado" são
  guardados. Imprimindo, pronto e entregue saem das impressões e entregas. Vender peça de um
  lote cria uma venda com `origemId`, sem filamento: ele já saiu do rolo na impressão.
- **Mexeu em regra ou na API, rode os testes.** `python testes/test_api.py` para a API,
  `python testes/test_enviar.py` para o programa do PC e
  `testes/index.html` no navegador para custo, saldo e sincronização. Para ver o app com um
  banco descartável, `python testes/servidor_local.py`.
- **Banco muda só por migração** numerada em `servidor/migracoes/`, com ida e volta.
- **Texto em português do Brasil**, direto, sem jargão técnico na tela.
- A marca está em `docs/marca/`, em SVG com `currentColor`, e o traço do `.AI` usa
  `var(--primary)`.

## Para onde isso vai

A ideia é migrar o back para FastAPI e o front para Ionic. A separação atual já prepara
o caminho: os `regras.js` são lógica pura; `js/base/storage.js` é a única porta de dados;
cada `tela.js` corresponde a uma tela e vira um componente. Mexa em um assunto por vez.
