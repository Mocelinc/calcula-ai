/* =========================================================================
   Calcula.AI — resultados/painel.js
   Tela Painel: o fechamento do período. Pega os registros de impressão e
   as despesas, passa por Resultados e mostra o lucro e o caixa, cada um com
   a sua conta. Primeiro o que pede ação (estoque acabando, dinheiro a
   receber); a contabilidade fina fica recolhida logo abaixo.
   Público: UI.Painel.{ load, bind, atualizar }
   ========================================================================= */

UI.Painel = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const moeda = Formato.moeda;

  let periodoLigado = false;

  function load() {
    if (!periodoLigado) {
      UI.ligarPeriodo({
        chips: $("atalhosPeriodo"), de: $("painelDe"), ate: $("painelAte"),
        livre: $("periodoLivrePainel"), aoMudar: render,
      });
      periodoLigado = true;
    }
    render();
  }

  function de() { return $("painelDe").value; }
  function ate() { return $("painelAte").value; }

  // --------------------------------------------------------------- Desenho

  function render() {
    if (!$("painelDestaques")) return;
    const registros = UI.Pedidos.registros().filter(Impressoes.vale);
    const despesas = Storage.getDespesas();
    const rolos = UI.Rolos.lista();
    const impressoras = Storage.getMachineProfiles();
    const pagamentos = Storage.getPagamentos();
    const c = Resultados.comparativo(registros, despesas, rolos, de(), ate(), impressoras, pagamentos);
    const ind = c.atual;

    const linhas = Resultados.ranking(registros, UI.Produtos.lista(), rolos, de(), ate());

    destaques(ind, c);
    lucro(ind, Resultados.porHora(linhas));
    caixa(ind);
    atencao(registros, rolos);
    comparativo(c);
    conferencia(ind);
    pessoal(ind);
    categorias(despesas);
    ranking(linhas);
    produtos(linhas);
    estoque(rolos);
    comprar(registros, rolos);
    falhas(Resultados.taxaDeFalha(registros, UI.Produtos.lista(), rolos, de(), ate()));
    mensal(Resultados.resumoMensal(registros, despesas, rolos, de(), ate(), impressoras, pagamentos));
  }

  function cor(valor) { return valor < 0 ? "ruim" : "boa"; }

  /** Uma linha "rótulo à esquerda, número à direita". */
  function preencherLinhas(alvo, itens) {
    $(alvo).innerHTML = itens.map(([rotulo, valor, classe = "", cor = ""]) => `
      <li class="${classe}">
        <span>${rotulo}</span>
        <span class="num ${cor}">${valor}</span>
      </li>`).join("");
  }

  /** A setinha de "subiu/desceu tanto". Gasto subindo é ruim; o resto é bom. */
  function variacao(v, gastoEhRuim) {
    if (v === null || v === undefined) return '<span class="variacao">—</span>';
    const sobe = v >= 0;
    const bom = gastoEhRuim ? !sobe : sobe;
    return `<span class="variacao ${bom ? "boa" : "ruim"}">${sobe ? "▲" : "▼"} ${Formato.pct(Math.abs(v))}</span>`;
  }

  /** " · acaba em ~5 dias", ou nada quando não dá para estimar. */
  function previsao(e) {
    return e.diasRestantes !== null ? ` · acaba em ~${Formato.plural(e.diasRestantes, "dia")}` : "";
  }

  /** Período anterior de mesma duração, como na planilha. */
  function comparativo(c) {
    if (!c.anterior) {
      $("painelComparativo").innerHTML = '<li class="nota">Escolha um período com data inicial e final para comparar.</li>';
      return;
    }
    const item = (rotulo, chave, gastoEhRuim = false) => [
      rotulo,
      `${moeda(c.atual[chave])} <small>antes ${moeda(c.anterior[chave])}</small> ${variacao(c.variacao[chave], gastoEhRuim)}`,
    ];
    preencherLinhas("painelComparativo", [
      item("Faturamento", "faturamento"),
      item("Lucro do período", "lucroPeriodo"),
      item("Despesas pagas", "totalDespesas", true),
      item("Caixa do período", "caixa"),
    ]);
  }

  /** O custo informado pela calculadora contra o material que saiu mesmo. */
  function conferencia(ind) {
    const c = ind.conferencia;
    if (c.custoInformado <= 0) {
      $("painelConferencia").innerHTML = '<li class="nota">Nenhuma venda registrada no período.</li>';
      return;
    }
    preencherLinhas("painelConferencia", [
      ["Custo informado na calculadora", moeda(c.custoInformado)],
      ["Custo real do material", moeda(c.custoMaterialReal)],
      ["Material como % do custo", `${Formato.pct(c.pctMaterial)}`],
      ["Outros custos embutidos", moeda(c.outrosCustos), "total", c.outrosCustos < 0 ? "ruim" : ""],
    ]);
  }

  function pessoal(ind) {
    const p = ind.pessoal, g = ind.guardado, f = ind.falhas;
    const outras = [
      ...(g.pecas ? [["Prontas, ainda não vendidas", `${Formato.plural(g.pecas, "peça")} · custo ${moeda(g.custoTotal)}`]] : []),
      ...(f.vezes ? [["Falhas", `${f.vezes} · ${Formato.gramasInteiras(f.pesoG)} · custo ${moeda(f.custoTotal)}`, "", "ruim"]] : []),
    ];
    if (!p.pecas) {
      if (outras.length) preencherLinhas("painelPessoal", outras);
      else $("painelPessoal").innerHTML = '<li class="nota">Nenhuma impressão de uso pessoal no período.</li>';
      return;
    }
    preencherLinhas("painelPessoal", [
      ...outras,
      ["Peças impressas para uso próprio", String(p.pecas)],
      ["Filamento consumido", Formato.gramasInteiras(p.pesoG)],
      ["Valor gasto em filamento", moeda(p.custoMaterial)],
      ["Custo total estimado das peças", moeda(p.custoTotal)],
      ["Do filamento do período", Formato.pct(p.pctDoFilamento), "nota"],
    ]);
  }

  function mensal(meses) {
    const corpo = $("painelMensal");
    if (!meses.length) {
      corpo.innerHTML = '<tr><td colspan="8" class="nota">Nada lançado no período.</td></tr>';
      return;
    }
    const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    corpo.innerHTML = meses.map((m) => {
      const [ano, mes] = m.mes.split("-");
      return `
        <tr>
          <td>${MES[Number(mes) - 1]}/${ano.slice(2)}</td>
          <td class="num">${moeda(m.faturamento)}</td>
          <td class="num">${moeda(m.custoPecas)}</td>
          <td class="num ${cor(m.lucroPeriodo)}"><strong>${moeda(m.lucroPeriodo)}</strong></td>
          <td class="num">${moeda(m.entrou)}</td>
          <td class="num">${moeda(m.totalDespesas)}</td>
          <td class="num ${cor(m.caixa)}"><strong>${moeda(m.caixa)}</strong></td>
          <td class="num">${Formato.quilos(m.pesoTotal)}</td>
        </tr>`;
    }).join("");
  }

  /** Os quatro números grandes, cada um com a comparação ao período anterior. */
  function destaques(ind, c) {
    const varia = (chave, gastoEhRuim = false) => {
      if (!c.anterior || c.variacao[chave] === null || c.variacao[chave] === undefined) return "";
      return `${variacao(c.variacao[chave], gastoEhRuim)} vs período anterior`;
    };
    const pecas = `${Formato.plural(ind.pecasVendidas, "peça")} vendida${ind.pecasVendidas === 1 ? "" : "s"}`;
    $("painelDestaques").innerHTML = `
      <div class="destaque">
        <span>Faturamento</span>
        <strong>${moeda(ind.faturamento)}</strong>
        <small>${varia("faturamento") || pecas}</small>
      </div>
      <div class="destaque destaque-forte">
        <span>Lucro do período</span>
        <strong class="${cor(ind.lucroPeriodo)}">${moeda(ind.lucroPeriodo)}</strong>
        <small>${varia("lucroPeriodo") || "vendas menos custos e despesas"}</small>
      </div>
      <div class="destaque">
        <span>Caixa do período</span>
        <strong class="${cor(ind.caixa)}">${moeda(ind.caixa)}</strong>
        <small>${varia("caixa") || "recebido menos pago"}</small>
      </div>
      <div class="destaque">
        <span>A receber</span>
        <strong class="${ind.aReceber > 0 ? "atencao" : ""}">${moeda(ind.aReceber)}</strong>
        <small>vendas ainda não pagas</small>
      </div>`;
  }

  /**
   * O que pede ação agora: rolos acabando e vendas sem pagamento. Olha
   * todas as datas, não só o período — conta a receber não some no mês seguinte.
   */
  function atencao(registros, rolos) {
    const itens = [];

    rolos.forEach((r) => {
      const e = UI.Rolos.estado(r);
      if (!e.pedeAtencao) return;
      const selo = e.status === "esgotado" ? '<span class="selo selo-esgotado">esgotado</span>'
        : e.status === "baixo" ? '<span class="selo selo-baixo">baixo</span>'
        : '<span class="selo selo-baixo">acabando</span>';
      itens.push({ ordem: e.pct, html: `${selo}<span><strong>${escapeHtml(r.nome)}</strong> <small>${Formato.gramasInteiras(e.restante)} restantes${previsao(e)}</small></span>` });
    });

    const rolosMapa = UI.Rolos.lista();
    registros
      .filter((r) => r.tipo === "venda" && r.statusPagamento !== "pago")
      .sort((a, b) => (a.data < b.data ? -1 : 1))
      .forEach((r) => {
        const total = Impressoes.totaisDoRegistro(r, rolosMapa).valorTotal;
        const falta = total - Impressoes.recebidoDe(r, total);
        if (falta < 0.005) return;
        const prod = UI.Produtos.produto(r.produtoId);
        const nome = prod ? prod.nome : r.produtoNome || "Venda";
        itens.push({ ordem: 1000, html: `<span class="selo selo-${r.statusPagamento}">${r.statusPagamento === "parcial" ? "parcial" : "a receber"}</span><span><strong>${escapeHtml(nome)}</strong> <small>${escapeHtml(r.cliente || "sem cliente")} · ${Formato.diaMes(r.data)} · ${falta < total ? `falta ${moeda(falta)} de ` : ""}${moeda(total)}</small></span>` });
      });

    itens.sort((a, b) => a.ordem - b.ordem);
    $("cardAtencao").classList.toggle("tem-itens", itens.length > 0);
    $("painelAtencao").innerHTML = itens.length
      ? itens.slice(0, 8).map((i) => `<li>${i.html}</li>`).join("") +
        (itens.length > 8 ? `<li class="nota">e mais ${itens.length - 8}…</li>` : "")
      : '<li class="nota">Nada pendente: estoque com folga e tudo recebido.</li>';
  }

  /** Cada desconto aparece com o sinal de menos; o último é o total. */
  function contas(alvo, linhas, notas) {
    preencherLinhas(alvo, [
      ...linhas.map(([rotulo, valor, classe = ""]) => [rotulo, moeda(valor), classe, valor < 0 ? "ruim" : classe ? "boa" : ""]),
      ...notas.map(([rotulo, valor]) => [rotulo, valor, "nota"]),
    ]);
  }

  /** O que as vendas renderam. O filamento entra pelo uso, no custo da peça. */
  function lucro(ind, hora) {
    contas("painelConta", [
      ["Faturamento", ind.faturamento],
      ["Custo das peças vendidas", -ind.custoPecas || 0],
      ["Lucro das vendas", ind.lucroVendas, "subtotal"],
      ...(ind.falhas.vezes ? [["Falhas", -ind.falhas.custoTotal || 0]] : []),
      ["Outras despesas", -ind.compras.outras || 0],
      ["Lucro do período", ind.lucroPeriodo, "total"],
    ], [
      ["Margem média das vendas", Formato.pct(ind.margemMedia)],
      ["Peças vendidas", `${ind.pecasVendidas} em ${Formato.plural(ind.vendas, "venda")}`],
      ["Ticket médio por venda", moeda(ind.ticketMedio)],
      ["Lucro das vendas por hora de impressora", textoPorHora(hora)],
      ["Filamento consumido", Formato.quilos(ind.pesoTotal)],
      ...(ind.pessoal.pecas ? [["Uso pessoal, fora do lucro", moeda(ind.pessoal.custoTotal)]] : []),
    ]);
  }

  /** O dinheiro que entrou e saiu. O filamento entra pela compra. */
  function caixa(ind) {
    const c = ind.compras;
    contas("painelCaixa", [
      ["Recebido, com os sinais de pedidos", ind.entrou],
      ...(c.filamento ? [["Compra de filamento", -c.filamento]] : []),
      ...(c.impressora ? [["Compra de impressora", -c.impressora]] : []),
      ["Outras despesas", -c.outras || 0],
      ["Caixa do período", ind.caixa, "total"],
    ], ind.aReceber ? [["Ainda a receber", moeda(ind.aReceber)]] : []);
  }

  /** Lista com barra proporcional — serve para categorias e ranking. */
  function barras(alvo, itens, vazio) {
    if (!itens.length) {
      $(alvo).innerHTML = `<li class="nota">${vazio}</li>`;
      return;
    }
    const maior = Math.max(...itens.map((i) => Math.abs(i.valor))) || 1;
    $(alvo).innerHTML = itens.slice(0, 6).map((i) => `
      <li>
        <div class="barra-topo">
          <span>${escapeHtml(i.rotulo)}</span>
          <span class="num">${moeda(i.valor)}</span>
        </div>
        <div class="barra"><div class="barra-fill ${i.classe || ""}" style="width:${(Math.abs(i.valor) / maior) * 100}%"></div></div>
        ${i.sub ? `<small>${escapeHtml(i.sub)}</small>` : ""}
      </li>`).join("");
  }

  function categorias(despesas) {
    const itens = Resultados.despesasPorCategoria(despesas, de(), ate())
      .map((c) => ({ rotulo: c.categoria, valor: c.valor }));
    barras("painelCategorias", itens, "Nenhuma despesa lançada no período.");
  }

  function ranking(linhas) {
    const itens = linhas
      .map((p) => ({ rotulo: p.nome, valor: p.lucro, classe: p.lucro < 0 ? "negativo" : "", sub: `${Formato.plural(p.qtd, "vendida")} · ${moeda(p.valor)} em vendas` }));
    barras("painelRanking", itens, "Nenhuma venda registrada no período.");
  }

  /** "R$ 5,20", com quantas vendas entraram quando faltou o tempo de alguma. */
  function textoPorHora(h) {
    if (h.lucroHora === null) return "sem dados";
    return `${moeda(h.lucroHora)}${h.comTempo < h.vendas ? ` <small class="sub">${h.comTempo} de ${Formato.plural(h.vendas, "venda")}</small>` : ""}`;
  }

  function produtos(linhas) {
    $("painelProdutos").innerHTML = linhas.map((l) => `
      <tr>
        <td>${escapeHtml(l.nome)}</td>
        <td class="num ${cor(l.lucroUnit)}">${moeda(l.lucroUnit)}</td>
        <td class="num ${l.lucroHora === null ? "" : cor(l.lucroHora)}">${textoPorHora(l)}</td>
        <td class="num ${cor(l.lucro)}"><strong>${moeda(l.lucro)}</strong></td>
        <td class="num">${l.qtd}</td>
        <td class="num">${Formato.pct(l.margem)}</td>
      </tr>`).join("") || '<tr><td colspan="6" class="nota">Nenhuma venda registrada no período.</td></tr>';
  }

  function estoque(rolos) {
    const itens = rolos
      .map((r) => ({ rolo: r, e: UI.Rolos.estado(r) }))
      .filter((x) => x.e.pedeAtencao)
      .sort((a, b) => a.e.pct - b.e.pct)
      .map((x) => ({
        rotulo: x.rolo.nome,
        valor: x.e.valorRestante,
        classe: x.e.status === "esgotado" ? "negativo" : "",
        sub: `${Formato.gramasInteiras(x.e.restante)} (${Formato.pct(x.e.pct)})${previsao(x.e)}`,
      }));
    barras("painelEstoque", itens, "Todos os rolos com folga. Nada para repor agora.");
  }

  /** Olha o estoque de hoje, não o período. */
  function comprar(registros, rolos) {
    const itens = Filamentos.paraComprar(rolos, registros, UI.Rolos.estado, Storage.getNegocio(), UI.isoLocal(new Date()),
      UI.Pedidos.filamento(UI.Pedidos.linhasDaFila()).tipos);
    if (!itens.length) {
      $("painelComprar").innerHTML = '<li class="nota">Nenhum filamento para comprar agora.</li>';
      return;
    }
    preencherLinhas("painelComprar", [
      ...itens.map((i) => [
        `${escapeHtml(i.nome)} <small class="sub">${i.restante > 0 ? `restam ${Formato.gramasInteiras(i.restante)}${previsao(i)}` : "acabou"}${i.naFila ? ` · os pedidos pedem ${Formato.gramasInteiras(i.naFila)}` : ""}${i.fornecedor ? ` · ${escapeHtml(i.fornecedor)}` : ""}</small>`,
        i.preco ? moeda(i.preco) : "sem preço"]),
      ["Um rolo de cada", moeda(itens.reduce((s, i) => s + i.preco, 0)), "total"],
    ]);
  }

  function falhas(f) {
    const quanto = (l) => `${l.falhas} de ${l.impressoes} · ${Formato.pct(l.pct)}`;
    const nota = !f.total.impressoes ? "Nenhuma impressão no período."
      : `Nenhuma falha registrada em ${f.total.impressoes} ${f.total.impressoes === 1 ? "impressão" : "impressões"}.`;
    [["painelFalhasProduto", f.produtos], ["painelFalhasFilamento", f.filamentos]].forEach(([alvo, linhas]) => {
      if (!linhas.length) $(alvo).innerHTML = `<li class="nota">${nota}</li>`;
      else preencherLinhas(alvo, linhas.map((l) => [escapeHtml(l.nome), quanto(l)]));
    });
    preencherLinhas("painelFalhasTotal", !f.total.falhas ? [] : [
      ["Impressões que falharam", quanto(f.total), "subtotal"],
      ["Filamento perdido", Formato.gramasInteiras(f.total.pesoG)],
      ["Custo perdido", moeda(f.total.custoTotal)],
      ["Tempo de impressora perdido", f.total.minutos ? Formato.tempo(f.total.minutos / 60) : "sem dados"],
    ]);
    $("cardFalhasTotal").hidden = !f.total.falhas;
  }

  // --------------------------------------------------------------- Eventos

  /** Baixa um dos arquivos, com os dados do período que está na tela. */
  function exportar(qual) {
    const registros = UI.Pedidos.registros(), despesas = Storage.getDespesas(), impressoras = Storage.getMachineProfiles();
    const rolos = UI.Rolos.lista(), produtos = UI.Produtos.lista();
    const texto = {
      impressoes: () => Csv.impressoes(registros, produtos, rolos, de(), ate()),
      produtos: () => Csv.produtos(Resultados.ranking(registros, produtos, rolos, de(), ate())),
      despesas: () => Csv.despesas(despesas, impressoras, de(), ate()),
      meses: () => Csv.meses(Resultados.resumoMensal(registros, despesas, rolos, de(), ate(), impressoras, Storage.getPagamentos())),
    }[qual]();
    if (texto.trim().split("\n").length < 2) { UI.flash("Nada para exportar neste período."); return; }
    const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `calcula-ai-${qual}${de() ? `-de-${de()}` : ""}${ate() ? `-ate-${ate()}` : ""}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Os atalhos de período são ligados em load(), pelo UI.ligarPeriodo.
  function bind() {
    $("painelExportar").addEventListener("click", (e) => {
      const b = e.target.closest("[data-csv]");
      if (b) exportar(b.dataset.csv);
    });
  }

  function atualizar() { render(); }

  return { load, bind, atualizar };
})();
