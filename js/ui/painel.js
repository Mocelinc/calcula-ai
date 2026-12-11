/* =========================================================================
   Calcula.AI — ui/painel.js
   Tela Painel: o fechamento do período. Pega os registros de impressão e
   as despesas, passa pelo Negocio e mostra o que entrou, o que saiu e o
   que sobrou. Primeiro o que pede ação (estoque acabando, dinheiro a
   receber); a contabilidade fina fica recolhida logo abaixo.
   Público: UI.Painel.{ load, bind, atualizar }
   ========================================================================= */

UI.Painel = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const moeda = (v) => Calculator.formatarMoeda(v);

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
    const registros = Storage.getRegistros();
    const despesas = Storage.getDespesas();
    const rolos = UI.Rolos.lista();
    const ind = Negocio.indicadores(registros, despesas, rolos, de(), ate());

    destaques(ind, Negocio.comparativo(registros, despesas, rolos, de(), ate()));
    conta(ind);
    atencao(registros, rolos);
    comparativo(registros, despesas, rolos);
    conferencia(ind);
    pessoal(ind);
    categorias(despesas);
    ranking(registros, rolos);
    estoque(rolos);
    mensal(registros, despesas, rolos);
  }

  /** Uma linha "rótulo à esquerda, número à direita". */
  function preencherLinhas(alvo, itens) {
    $(alvo).innerHTML = itens.map(([rotulo, valor, classe = "", cor = ""]) => `
      <li class="${classe}">
        <span>${rotulo}</span>
        <span class="num ${cor}">${valor}</span>
      </li>`).join("");
  }

  /** Período anterior de mesma duração, como na planilha. */
  function comparativo(registros, despesas, rolos) {
    const c = Negocio.comparativo(registros, despesas, rolos, de(), ate());
    if (!c.anterior) {
      $("painelComparativo").innerHTML = '<li class="nota">Escolha um período com data inicial e final para comparar.</li>';
      return;
    }
    const seta = (v, gastoEhRuim) => {
      if (v === null) return '<span class="variacao">—</span>';
      const sobe = v >= 0;
      const bom = gastoEhRuim ? !sobe : sobe;
      return `<span class="variacao ${bom ? "boa" : "ruim"}">${sobe ? "▲" : "▼"} ${Math.abs(v).toFixed(0)}%</span>`;
    };
    const item = (rotulo, chave, gastoEhRuim = false) => [
      rotulo,
      `${moeda(c.atual[chave])} <small>antes ${moeda(c.anterior[chave])}</small> ${seta(c.variacao[chave], gastoEhRuim)}`,
    ];
    preencherLinhas("painelComparativo", [
      item("Faturamento", "faturamento"),
      item("Despesas", "totalDespesas", true),
      item("Lucro das vendas", "lucroVendas"),
      item("Resultado líquido", "resultadoLiquido"),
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
      ["Material como % do custo", `${c.pctMaterial.toFixed(0)}%`],
      ["Outros custos embutidos", moeda(c.outrosCustos), "total", c.outrosCustos < 0 ? "ruim" : ""],
    ]);
  }

  function pessoal(ind) {
    const p = ind.pessoal;
    if (!p.pecas) {
      $("painelPessoal").innerHTML = '<li class="nota">Nenhuma impressão de uso pessoal no período.</li>';
      return;
    }
    preencherLinhas("painelPessoal", [
      ["Peças impressas para uso próprio", String(p.pecas)],
      ["Filamento consumido", `${p.pesoG.toFixed(0)} g`],
      ["Valor gasto em filamento", moeda(p.custoMaterial)],
      ["Custo total estimado das peças", moeda(p.custoTotal)],
      ["Do filamento do período", `${p.pctDoFilamento.toFixed(0)}%`, "nota"],
    ]);
  }

  function mensal(registros, despesas, rolos) {
    const meses = Negocio.resumoMensal(registros, despesas, rolos, de(), ate());
    const corpo = $("painelMensal");
    if (!meses.length) {
      corpo.innerHTML = '<tr><td colspan="6" class="nota">Nada lançado no período.</td></tr>';
      return;
    }
    const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    corpo.innerHTML = meses.map((m) => {
      const [ano, mes] = m.mes.split("-");
      return `
        <tr>
          <td>${MES[Number(mes) - 1]}/${ano.slice(2)}</td>
          <td class="num">${moeda(m.receitas)}</td>
          <td class="num">${moeda(m.custoPecas)}</td>
          <td class="num">${moeda(m.despesas)}</td>
          <td class="num ${m.resultado < 0 ? "ruim" : "boa"}"><strong>${moeda(m.resultado)}</strong></td>
          <td class="num">${(m.filamentoG / 1000).toFixed(2).replace(".", ",")} kg</td>
        </tr>`;
    }).join("");
  }

  /** Os quatro números grandes, cada um com a comparação ao período anterior. */
  function destaques(ind, c) {
    const sinal = ind.resultadoLiquido >= 0 ? "boa" : "ruim";
    const varia = (chave, gastoEhRuim = false) => {
      if (!c.anterior || c.variacao[chave] === null || c.variacao[chave] === undefined) return "";
      const v = c.variacao[chave];
      const sobe = v >= 0;
      const bom = gastoEhRuim ? !sobe : sobe;
      return `<span class="variacao ${bom ? "boa" : "ruim"}">${sobe ? "▲" : "▼"} ${Math.abs(v).toFixed(0)}%</span> vs período anterior`;
    };
    const pecas = `${ind.pecasVendidas} peça${ind.pecasVendidas === 1 ? "" : "s"} vendida${ind.pecasVendidas === 1 ? "" : "s"}`;
    $("painelDestaques").innerHTML = `
      <div class="destaque">
        <span>Faturamento</span>
        <strong>${moeda(ind.faturamento)}</strong>
        <small>${varia("faturamento") || pecas}</small>
      </div>
      <div class="destaque">
        <span>Despesas</span>
        <strong>${moeda(ind.totalDespesas)}</strong>
        <small>${varia("totalDespesas", true) || "saídas do caixa no período"}</small>
      </div>
      <div class="destaque destaque-forte">
        <span>Resultado líquido</span>
        <strong class="${sinal}">${moeda(ind.resultadoLiquido)}</strong>
        <small>${varia("resultadoLiquido") || `margem média ${ind.margemMedia.toFixed(0)}%`}</small>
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
    const cfg = Storage.getNegocio();
    const itens = [];

    rolos.forEach((r) => {
      const e = Negocio.estadoDoRolo(r, registros, cfg);
      const acabando = e.diasRestantes !== null && e.diasRestantes <= cfg.alertaTerminoDias;
      if (e.status === "ok" && !acabando) return;
      const selo = e.status === "esgotado" ? '<span class="selo selo-esgotado">esgotado</span>'
        : e.status === "baixo" ? '<span class="selo selo-baixo">baixo</span>'
        : '<span class="selo selo-baixo">acabando</span>';
      const quando = e.diasRestantes !== null ? ` · acaba em ~${e.diasRestantes} dia${e.diasRestantes === 1 ? "" : "s"}` : "";
      itens.push({ ordem: e.pct, html: `${selo}<span><strong>${escapeHtml(r.nome)}</strong> <small>${e.restante.toFixed(0)} g restantes${quando}</small></span>` });
    });

    const rolosMapa = UI.Rolos.lista();
    registros
      .filter((r) => r.tipo === "venda" && r.statusPagamento !== "pago")
      .sort((a, b) => (a.data < b.data ? -1 : 1))
      .forEach((r) => {
        const t = Negocio.totaisDoRegistro(r, rolosMapa);
        const prod = UI.Produtos.produto(r.produtoId);
        const nome = prod ? prod.nome : r.produtoNome || "Venda";
        const [, m, d] = (r.data || "--").split("-");
        itens.push({ ordem: 1000, html: `<span class="selo selo-${r.statusPagamento}">${r.statusPagamento === "parcial" ? "parcial" : "a receber"}</span><span><strong>${escapeHtml(nome)}</strong> <small>${escapeHtml(r.cliente || "sem cliente")} · ${d}/${m} · ${moeda(t.valorTotal)}</small></span>` });
      });

    itens.sort((a, b) => a.ordem - b.ordem);
    $("cardAtencao").classList.toggle("tem-itens", itens.length > 0);
    $("painelAtencao").innerHTML = itens.length
      ? itens.slice(0, 8).map((i) => `<li>${i.html}</li>`).join("") +
        (itens.length > 8 ? `<li class="nota">e mais ${itens.length - 8}…</li>` : "")
      : '<li class="nota">Nada pendente: estoque com folga e tudo recebido.</li>';
  }

  function conta(ind) {
    const linhas = [
      ["Faturamento", ind.faturamento, ""],
      ["Custo das peças vendidas", -ind.custoPecas || 0, ""],
      ["Lucro das vendas", ind.lucroVendas, "subtotal"],
      ["Despesas do período", -ind.totalDespesas || 0, ""],
      ["Resultado líquido", ind.resultadoLiquido, "total"],
    ];
    $("painelConta").innerHTML = linhas.map(([rotulo, valor, classe]) => `
      <li class="${classe}">
        <span>${rotulo}</span>
        <span class="num ${valor < 0 ? "ruim" : classe === "total" || classe === "subtotal" ? "boa" : ""}">${moeda(valor)}</span>
      </li>`).join("") + `
      <li class="nota"><span>Margem média das vendas</span><span class="num">${ind.margemMedia.toFixed(0)}%</span></li>
      <li class="nota"><span>Peças vendidas</span><span class="num">${ind.pecasVendidas} em ${ind.vendas} venda${ind.vendas === 1 ? "" : "s"}</span></li>
      <li class="nota"><span>Ticket médio por venda</span><span class="num">${moeda(ind.ticketMedio)}</span></li>
      <li class="nota"><span>Já recebido</span><span class="num">${moeda(ind.recebido)}</span></li>
      <li class="nota"><span>Filamento consumido</span><span class="num">${(ind.pesoTotal / 1000).toFixed(2).replace(".", ",")} kg</span></li>`;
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
    const itens = Negocio.despesasPorCategoria(despesas, de(), ate())
      .map((c) => ({ rotulo: c.categoria, valor: c.valor }));
    barras("painelCategorias", itens, "Nenhuma despesa lançada no período.");
  }

  function ranking(registros, rolos) {
    const itens = Negocio.ranking(registros, UI.Produtos.lista(), rolos, de(), ate())
      .map((p) => ({ rotulo: p.nome, valor: p.lucro, classe: p.lucro < 0 ? "negativo" : "", sub: `${p.qtd} vendida${p.qtd === 1 ? "" : "s"} · ${moeda(p.valor)} em vendas` }));
    barras("painelRanking", itens, "Nenhuma venda registrada no período.");
  }

  function estoque(rolos) {
    const regs = Storage.getRegistros();
    const cfg = Storage.getNegocio();
    const itens = rolos
      .map((r) => ({ rolo: r, e: Negocio.estadoDoRolo(r, regs, cfg) }))
      .filter((x) => x.e.status !== "ok" || (x.e.diasRestantes !== null && x.e.diasRestantes <= cfg.alertaTerminoDias))
      .sort((a, b) => a.e.pct - b.e.pct)
      .map((x) => ({
        rotulo: x.rolo.nome,
        valor: x.e.restante * x.e.custoG,
        classe: x.e.status === "esgotado" ? "negativo" : "",
        sub: `${x.e.restante.toFixed(0)} g (${x.e.pct.toFixed(0)}%)` +
             (x.e.diasRestantes !== null ? ` · acaba em ~${x.e.diasRestantes} dia${x.e.diasRestantes === 1 ? "" : "s"}` : ""),
      }));
    barras("painelEstoque", itens, "Todos os rolos com folga. Nada para repor agora.");
  }

  // --------------------------------------------------------------- Eventos

  function bind() {
    // Os atalhos de período são ligados em load(), pelo UI.ligarPeriodo.
  }

  function atualizar() { render(); }

  return { load, bind, atualizar };
})();
