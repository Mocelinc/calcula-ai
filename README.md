<div align="center">

<img src="docs/banner.svg" alt="Calcula.AI" width="760">

<br>

**Do custo da peça ao lucro do mês, para quem imprime em 3D.**

[**Abrir o app**](https://mocelinc.github.io/calcula-ai/) &nbsp;·&nbsp;
[O que ele faz](#o-que-ele-faz) &nbsp;·&nbsp;
[Como calcula](#como-o-preço-é-calculado) &nbsp;·&nbsp;
[Seus dados](#onde-ficam-os-seus-dados) &nbsp;·&nbsp;
[Rodar a sua cópia](#rodando-a-sua-cópia)

<br>

<img src="docs/telas/capa.webp" alt="A calculadora aberta no computador e o painel do mês aberto no celular" width="920">

<sub>As telas desta página usam dados de exemplo.</sub>

</div>

## O problema

Quem imprime em 3D para vender costuma cobrar pelo peso do filamento e parar por aí. Ficam de fora a energia de oito horas de máquina ligada, o desgaste da impressora, o seu tempo, a embalagem e as peças que foram para o lixo.

O Calcula.AI põe tudo isso na conta, na hora, enquanto você digita. Depois que a peça sai da mesa, ele continua: desconta o filamento do rolo, registra a venda e mostra o que sobrou no mês.

## O que ele faz

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/telas/calculadora.webp" alt="Tela da calculadora, com o preço e de onde ele vem">

**Calcula o preço de verdade**

Digite o tempo e o peso que o fatiador mostrou. O preço aparece na hora, com cada parte do custo à vista. Aceita peça de várias cores, mesa cheia e preço de vitrine (R$ 38,23 vira R$ 39,90).
</td>
<td width="50%" valign="top">
<img src="docs/telas/estoque.webp" alt="Tela de estoque, com um cartão por rolo de filamento">

**Cuida dos rolos**

Um cartão por rolo, com o que resta em gramas. O peso desconta sozinho a cada impressão registrada, e o app avisa quando um rolo está perto do fim.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/telas/vendas.webp" alt="Tela de vendas e impressões, com custo, valor e lucro por linha">

**Registra cada impressão**

Venda ou uso pessoal, com cliente, custo, lucro e pagamento. Dá para ver só o que falta receber.
</td>
<td width="50%" valign="top">
<img src="docs/telas/painel.webp" alt="Painel do mês, com faturamento, despesas e resultado">

**Fecha o mês**

Lucro e caixa separados, comparados com o período anterior. Mostra o lucro por produto, as falhas, o que comprar e exporta para planilha.
</td>
</tr>
</table>

**Cuida dos pedidos:** do orçamento à entrega, com fila de impressão, clientes e pagamento em partes. A tela Hoje mostra só o que pede uma ação sua.

**Cria chaveiros, carimbos e placas com QR:** cole uma lista de nomes, ponha a logo do cliente ou use os dois. A imagem vira contorno no próprio aparelho, e cada linha vira um `.3mf` pronto para o Bambu Studio. O carimbo sai com o cabo de encaixe, o chaveiro pode ter um vão para tag NFC e a placa leva QR de link, Pix ou Wi-Fi. O app avisa quando o traço fica fino demais para o bico.

**E também:** custo calculado sozinho quando você salva a peça no Bambu Studio (com o servidor de casa), cadastro de produtos com foto e custo médio, orçamento pronto para mandar ao cliente, backup em um arquivo só, instalação no celular e uso sem internet.

### Oito temas

<div align="center">
<img src="docs/telas/temas.webp" alt="O painel nos oito temas: Dracula, Nord, Tokyo Night, Gruvbox, Catppuccin, Minimalista, Ocean e Solarized" width="920">
</div>

## Como o preço é calculado

| Parte | Conta |
| --- | --- |
| Filamento | peso de cada material ÷ 1000 × preço por kg |
| Energia | watts ÷ 1000 × horas × tarifa do kWh |
| Depreciação | valor da máquina ÷ vida útil em horas × horas |
| Mão de obra | minutos de preparo ÷ 60 × valor da sua hora |
| **Custo** | soma de tudo + embalagem + extras, com a perda por falha |
| **Preço** | custo + margem de lucro |

<details>
<summary><b>Detalhes que mudam o número</b></summary>

<br>

- **Vários na mesma mesa:** filamento, energia, depreciação e mão de obra são divididos pela quantidade de peças. Embalagem e extras continuam por peça.
- **Preço de vitrine:** sobe até o próximo múltiplo de R$ 5 e tira R$ 0,10. Nunca fica abaixo do preço calculado.
- **Duas margens diferentes:** na calculadora, a margem é sobre o **custo** (100% dobra o preço). Em Produtos e no Painel, é a parte do **preço** que vira lucro. A mesma peça aparece com 100% em uma e 50% na outra.
- **Valores de partida:** a impressora, os dois filamentos e a tarifa de energia vêm preenchidos com exemplos. Troque pelos seus antes de confiar no preço.
- **Lucro e caixa são duas contas:** o lucro é o que foi vendido menos o custo das peças, as falhas e as outras despesas. O caixa é o que entrou menos tudo o que foi pago. O rolo sai do caixa na compra, e do lucro aos poucos, no custo de cada peça.

</details>

## Onde ficam os seus dados

| | No site público | No seu servidor de casa |
| --- | --- | --- |
| **Onde ficam** | só no navegador em que você digitou | no aparelho e no seu servidor |
| **Celular e PC veem o mesmo** | não | sim |
| **Precisa de** | nada | uma chave de acesso, digitada uma vez por aparelho |

Não há conta, cookie nem rastreamento. Limpar os dados do site no navegador apaga tudo, então use **Ajustes → Exportar dados** de vez em quando. O arquivo de backup não tem senha e leva os nomes dos seus clientes: guarde em lugar seguro.

## Rodando a sua cópia

Baixe o projeto e sirva a pasta. Com Python instalado:

```bash
python -m http.server 8080
```

Depois, abra `http://localhost:8080`.

<details>
<summary><b>Servidor de casa: celular e PC com os mesmos dados</b></summary>

<br>

É uma API pequena em FastAPI, que guarda tudo em um banco SQLite.

- O app grava primeiro no aparelho. Se o servidor cair, você continua trabalhando, e o que faltou sobe depois.
- Dois aparelhos podem editar ao mesmo tempo. Se mudarem coisas diferentes, as duas ficam; se mudarem o mesmo campo, vale quem sincronizou por último.
- Há scripts para atualizar, fazer backup diário e copiar o backup para um PC.

O passo a passo está em [`servidor/LEIAME.md`](servidor/LEIAME.md). Ele descreve a instalação deste projeto, em Linux com Docker, e pode precisar de ajustes na sua.

</details>

<details>
<summary><b>Como o código está organizado</b></summary>

<br>

HTML, CSS e JavaScript puros: sem build, sem framework e sem biblioteca externa.

```
index.html        todas as telas
css/              temas, componentes e o que muda no celular
js/base/          dados, sincronização, formatos e navegação
js/modulos/       um assunto por pasta: regras.js faz as contas, os outros cuidam da tela
servidor/         API, publicação e backup
pc/               cópia do backup e cálculo das peças salvas no Bambu Studio
testes/           regras e API
```

Para mexer no código, comece pelo [`CLAUDE.md`](CLAUDE.md), que diz qual arquivo abrir para cada tarefa. Para o visual, veja [`docs/DESIGN.md`](docs/DESIGN.md).

**Testes das regras:** com a pasta servida, abra `http://localhost:8080/testes/`.
**Testes da API e do programa do PC:** `python testes/test_api.py` e `python testes/test_enviar.py`, com `fastapi` e `uvicorn` instalados.

</details>

## Sobre o nome

O `.AI` não é enfeite: **o projeto inteiro foi construído em parceria com uma IA**, das regras de negócio à interface. As ideias, as decisões e a validação são humanas; o código nasceu de uma conversa.

<div align="center">
<br>
Feito para quem quer parar de vender no prejuízo.
</div>
