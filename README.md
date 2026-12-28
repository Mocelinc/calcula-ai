<div align="center">

<img src="docs/banner.svg" alt="Calcula.AI" width="720">

### Custos, preços e gestão para quem imprime em 3D

Descubra quanto realmente custa cada peça (filamento, energia, desgaste da máquina, seu tempo e o risco de falha), chegue num preço de venda consciente e acompanhe estoque, vendas e despesas no mesmo lugar.

[**🔗 Abrir a calculadora**](https://mocelinc.github.io/calcula-ai/)

</div>

---

## 🤖 Sobre o nome

**Calcula.AI**, e o `.AI` não é enfeite: **o projeto inteiro foi construído em parceria com uma IA**, de regras de negócio e arquitetura a interface, paletas de cor, correção de bugs e deploy. A ideia, as decisões de produto e a validação são humanas; a implementação nasceu de uma conversa. O nome é uma piada honesta sobre a própria origem do projeto.

---

## 🎯 O problema

Quem imprime em 3D pra vender costuma precificar no chute, normalmente só pelo peso do filamento. O que fica de fora:

- ⚡ A **energia** que a impressora consumiu durante 8 horas ligada
- 🖨️ A **depreciação** da máquina: cada hora impressa gasta um pedaço dela
- ⏱️ O **seu tempo** de preparo, remoção de suporte e acabamento
- 💥 As peças que **falharam** e foram pro lixo
- 📦 Embalagem, e o **lucro** que sobra depois de tudo isso

O Calcula.AI junta tudo isso numa tela só, atualizando o preço enquanto você digita. Depois que a peça sai da mesa, ele continua a conta: desconta o filamento do rolo, registra a venda e mostra quanto sobrou no mês.

---

## ✨ O que ele faz

**Calculadora**
- Preço atualizado enquanto você digita, sem botão "calcular"
- Tempo de impressão em horas e minutos, do jeito que o fatiador mostra
- **Vários filamentos** na mesma peça, cada um com seu peso e seu preço por quilo
- Preço do filamento **editável na hora**, só naquele orçamento: testa "e se o rolo custasse R$ 140?" sem mexer no cadastro
- Lucro em botões de 50%, 75%, 100% e 200%, ou no valor que você quiser, com um selo que vai de *Baixa* a *Premium*
- **Preço de vitrine**: arredonda para finais como R$ 44,90 (R$ 43,20 vira **R$ 44,90**)
- **Modo lote**: imprimiu 10 peças na mesma mesa? Informe o tempo e o peso do lote inteiro e o custo é dividido entre elas
- **Perda por falha** embutida no custo, pra cobrir as peças que vão pro lixo
- Uma barra e uma lista que mostram **de onde vem o preço**, item por item
- Um aviso de quantas peças como aquela pagam a sua impressora
- **Copiar orçamento** gera o texto pronto pra mandar ao cliente, e **Salvar como produto** leva a peça e o custo para o cadastro

**Estoque de filamentos**
- Um cartão por rolo, com o que resta, o valor pago por quilo e uma barra de nível
- O peso restante **se desconta sozinho** conforme você registra impressões
- Aviso de estoque baixo e, quando já existe consumo registrado, uma estimativa de em quantos dias o rolo acaba

**Vendas e impressões**
- Cada linha é uma impressão: venda ou uso pessoal, com cliente, quantidade, custo, valor, lucro e pagamento (pago, pendente ou parcial)
- Uma impressão pode usar mais de um rolo
- Filtros por período, por tipo e por vendas **a receber**

**Produtos, despesas e painel**
- Produtos com foto, preço de venda, custo médio e margem. O custo médio acompanha as impressões registradas
- Despesas com categoria, fornecedor e quantidade
- Painel com faturamento, despesas e resultado, comparados ao período anterior de mesma duração, e o total a receber
- Uma lista do que **precisa de atenção**: rolos acabando e vendas ainda não pagas
- Produtos que mais deram lucro, despesas por categoria e resumo mês a mês

**No dia a dia**
- Funciona no computador e no celular
- Dá para instalar o site no celular e abrir sem internet
- Backup num arquivo `.json`, com as fotos dos produtos
- **8 paletas de cor**, com amostras no menu:

  🌙 **Escuras:** Dracula · Nord · Tokyo Night · Gruvbox · Catppuccin
  ☀️ **Claras:** Minimalista · Ocean · Solarized

---

## 🧮 Como o cálculo funciona

```
Filamento     = Σ (peso de cada material ÷ 1000) × preço por kg
Energia       = (watts ÷ 1000) × horas de impressão × tarifa do kWh
Depreciação   = (valor da máquina ÷ vida útil em horas) × horas de impressão
Mão de obra   = (minutos de preparo ÷ 60) × valor da sua hora

Custo base    = Filamento + Energia + Depreciação + Mão de obra + Embalagem + Extras
Custo final   = Custo base × (1 + perda por falha)
Preço         = Custo final × (1 + margem de lucro)
```

No **modo lote**, filamento, energia, depreciação e mão de obra são divididos pela quantidade de peças, porque o tempo, o peso e o preparo informados cobrem a mesa inteira. Embalagem e extras continuam por peça: as peças imprimem juntas, mas cada uma vai no seu saquinho.

O **preço de vitrine** sobe até o próximo múltiplo de R$ 5 e tira R$ 0,10. Ele nunca fica abaixo do preço calculado.

> **Duas margens diferentes.** Na calculadora, a margem de lucro é aplicada **sobre o custo**: 100% quer dizer que, para cada R$ 1,00 de custo, você ganha R$ 1,00. Nas telas de Produtos e Painel, a margem é a parte do **preço** que vira lucro. A mesma peça aparece com 100% numa conta e 50% na outra.

> **Confira os valores de partida.** Valor da sua hora, preparo, embalagem, extras e perda por falha começam em **zero**. Já a impressora, os dois filamentos e a tarifa de energia vêm preenchidos com **exemplos**: troque pelos seus antes de confiar no preço. Se a vida útil da máquina estiver em zero, a depreciação sai da conta.

No Painel, o resultado do período é `faturamento − custo das peças vendidas − despesas lançadas`. Uso pessoal não entra no faturamento.

---

## 🔒 Privacidade: onde ficam os seus dados

**No site público, os dados ficam no seu navegador.** Não há conta, cookie nem ferramenta de rastreamento. Produtos, vendas, clientes, fotos e ajustes ficam guardados no aparelho em que você digitou, e não aparecem nos outros. Ao abrir, o app procura um servidor no mesmo endereço do site; no site público não existe nenhum, então nada do que você lançou é enviado.

**Quem monta o servidor de casa escolhe sincronizar.** Nesse caso, o app é aberto pelo endereço do próprio servidor, e os dados e as fotos são enviados para ele, para o celular e o computador verem a mesma coisa. Cada aparelho precisa de uma chave de acesso, digitada uma vez em **Ajustes**. A chave fica guardada no aparelho e não entra no backup. O tema de cores também não é sincronizado: cada aparelho pode ter o seu.

Três cuidados:

- **Faça backup.** Limpar os dados do site no navegador apaga tudo. Use **Ajustes → Exportar dados** de vez em quando.
- **O arquivo de backup não tem senha.** Ele leva os nomes de clientes que você cadastrou: guarde num lugar seu.
- **Importar um backup substitui** os dados atuais do aparelho pelos do arquivo. Com o servidor de casa, a troca vale também para ele e para os outros aparelhos.

---

## 🚀 Rodando

Para usar, basta [abrir o site](https://mocelinc.github.io/calcula-ai/).

Para rodar a sua cópia, baixe o projeto e sirva a pasta com qualquer servidor simples. Com Python instalado:

```bash
python -m http.server 8080
```

Depois abra `http://localhost:8080`.

O modo sem internet precisa de HTTPS ou de `localhost`. Num endereço HTTP comum, o app funciona, mas não fica guardado para abrir sem conexão.

**Publicar no GitHub Pages:** `Settings` → `Pages` → Source **Deploy from a branch** → branch `main`, pasta `/(root)`.

---

## 🏠 Servidor de casa (opcional)

Serve para o celular e o computador enxergarem os mesmos dados. É uma API pequena em **FastAPI**, que guarda tudo num banco **SQLite**.

- O app continua gravando no aparelho primeiro. Se o servidor estiver fora do ar, você segue trabalhando, e o que faltou sobe quando ele voltar.
- Se dois aparelhos mudarem coisas diferentes, as duas mudanças ficam. Se mudarem o mesmo campo, vale a de quem sincronizou por último.
- Há scripts para atualizar o servidor, fazer o backup diário e copiar esse backup para um PC.

O passo a passo está em [`servidor/LEIAME.md`](servidor/LEIAME.md). Ele descreve a instalação usada neste projeto, em Linux com Docker, e pode precisar de ajustes na sua.

O site público não se conecta a esse servidor. Para levar os dados de um para o outro, exporte o backup em um e importe no outro.

---

## 🗂️ Estrutura

As partes principais:

```
calcula-ai/
├── index.html              Todas as telas e as janelas de cadastro
├── manifest.json, sw.js    Instalação no aparelho e uso sem internet
├── css/
│   ├── themes.css          As 8 paletas, cada uma como um conjunto de variáveis
│   ├── base.css            Corpo da página e escala de texto
│   ├── layout.css          Barra lateral, marca, menu de temas e área de conteúdo
│   ├── components.css      Cards, formulários e botões
│   ├── calc.css            Tela da calculadora
│   ├── lists.css           Grades das telas de lista e de ajustes
│   ├── operacao.css        Tabelas, selos, estoque, janelas e painel
│   ├── utils.css           Ajustes finos
│   └── mobile.css          Tudo que muda no celular
├── js/
│   ├── main.js             Ponto de entrada
│   ├── base/
│   │   ├── contas.js       Números, margem e períodos
│   │   ├── formato.js      Moeda, gramas e datas
│   │   ├── sincronia.js    Junta o que dois aparelhos mudaram
│   │   ├── storage.js      Dados do aparelho, backup e conversa com o servidor
│   │   ├── theme.js        Lista de temas e troca de tema
│   │   └── ui.js           Navegação e avisos
│   └── modulos/
│       ├── calculadora/    regras.js, entrada.js, materiais.js, resultado.js
│       ├── filamentos/     regras.js, tela.js
│       ├── impressoes/     regras.js, tela.js (vendas e impressões)
│       ├── produtos/       tela.js
│       ├── resultados/     regras.js, painel.js, despesas.js
│       └── ajustes/        tela.js, impressoras.js
├── servidor/               API, publicação e backup do servidor de casa
├── pc/                     Cópia do backup do servidor para o computador
├── testes/                 Testes das regras e da API
└── docs/                   Mapa visual, arquivos da marca e a capa deste README
```

Cada módulo cuida de um assunto. Os arquivos `regras.js` têm as contas, e os outros cuidam da tela.

O site é HTML, CSS e JavaScript puros: sem build, sem framework, sem `node_modules` e sem biblioteca externa. Para mexer no código, comece pelo [`CLAUDE.md`](CLAUDE.md), que diz qual arquivo abrir para cada tarefa. Para mexer no visual, veja o [`docs/DESIGN.md`](docs/DESIGN.md).

### Testes

- **Regras** (custo, estoque, lucro e sincronização): com a pasta servida como acima, abra `http://localhost:8080/testes/`.
- **API:** precisa de Python com `fastapi` e `uvicorn`.

  ```bash
  python testes/test_api.py
  ```

- **Site e API juntos**, com um banco descartável:

  ```bash
  python testes/servidor_local.py
  ```

---

<div align="center">

Feito para makers que querem parar de vender no prejuízo. 🖨️

</div>
