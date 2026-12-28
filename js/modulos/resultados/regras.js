/* =========================================================================
   Calcula.AI — resultados/regras.js
   O fechamento do período: faturamento, lucro, caixa e comparações.
   Lucro e caixa são contas separadas. O lucro usa o custo da peça, e o caixa
   usa o que você pagou. Somar os dois contaria o filamento duas vezes.
   Puro: sem DOM e sem storage — recebe listas, devolve números.
   ========================================================================= */

const Resultados = (() => {

  function totalDaDespesa(d) { return Contas.num(d.valorUnit) * Contas.quantidade(d); }

  /**
   * A compra que volta para o lucro pelo custo da peça: o filamento, pelo uso,
   * e a impressora cadastrada, pelo desgaste por hora. A impressora é a despesa
   * do mesmo valor do cadastro, porque a categoria também guarda outras coisas.
   * @returns {""|"filamento"|"impressora"} vazio quando a despesa desconta do lucro
   */
  function jaNoCusto(despesa, impressoras) {
    if (Formato.semAcento(despesa.categoria).startsWith("filamento")) return "filamento";
    const valor = totalDaDespesa(despesa);
    const impressora = Formato.semAcento(despesa.categoria).startsWith("equipamento") && valor > 0 &&
      (impressoras || []).some((m) => Contas.num(m.vidaUtilHoras) > 0 && Math.abs(Contas.num(m.valorCompra) - valor) < 0.01);
    return impressora ? "impressora" : "";
  }

  /**
   * Os números do painel, no período escolhido. Uso pessoal fica fora do
   * faturamento e do lucro.
   *   lucro = vendido − custo das peças vendidas − falhas − outras despesas
   *   caixa = o que entrou − tudo que foi pago
   * O que entrou: venda avulsa conta na data dela, e pedido conta no dia de cada
   * pagamento, mesmo antes da entrega.
   * @param {Array} registros com o pagamento dos pedidos aplicado (UI.Pedidos.registros)
   */
  function indicadores(registros, despesas, rolos, de, ate, impressoras, pagamentos) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const saidas = Impressoes.saidasDosLotes(registros);
    const pedidosVendidos = new Set();         // pedido com vários itens é uma venda só
    const noPeriodo = (registros || []).filter((r) => Impressoes.vale(r) && Contas.dentroDoPeriodo(r.data, de, ate));

    let entrou = (pagamentos || []).filter((p) => !p.desfeitoEm && Contas.dentroDoPeriodo(p.data, de, ate))
      .reduce((s, p) => s + Contas.num(p.valor), 0);
    let faturamento = 0, recebido = 0, aReceber = 0, custoPecas = 0, custoMaterialVendas = 0;
    let pesoVendido = 0, pecasVendidas = 0, vendas = 0;
    const guardado = { pecas: 0, pesoG: 0, custoTotal: 0 };   // prontas, ainda não vendidas
    const falhas = { vezes: 0, pesoG: 0, custoTotal: 0 };
    let pesoTotal = 0;                         // o que saiu dos rolos no período
    let pesoPessoal = 0, pecasPessoais = 0, custoPessoal = 0, materialPessoal = 0;

    noPeriodo.forEach((reg) => {
      const t = Impressoes.totaisDoRegistro(reg, mapa);
      if (!reg.origemId) pesoTotal += t.pesoTotalG;
      if (reg.tipo === "venda") {
        if (!pedidosVendidos.has(reg.pedidoId)) vendas++;
        if (reg.pedidoId) pedidosVendidos.add(reg.pedidoId);
        faturamento += t.valorTotal;
        custoPecas += t.custoTotal;
        custoMaterialVendas += t.custoMaterialTotal;
        pesoVendido += t.pesoTotalG;
        pecasVendidas += t.qtd;
        const pago = Impressoes.recebidoDe(reg, t.valorTotal);
        recebido += pago;
        aReceber += t.valorTotal - pago;
        if (!reg.pedidoId) entrou += pago;
      } else if (reg.tipo === "guardado") {
        const resta = Math.max(0, Impressoes.restaNoLote(reg, saidas));
        guardado.pecas += resta; guardado.pesoG += t.pesoUnitG * resta; guardado.custoTotal += t.custoUnit * resta;
      } else if (reg.tipo === "falha") {
        falhas.vezes++; falhas.pesoG += t.pesoTotalG; falhas.custoTotal += t.custoTotal;
      } else {
        pesoPessoal += t.pesoTotalG;
        pecasPessoais += t.qtd;
        custoPessoal += t.custoTotal;
        materialPessoal += t.custoMaterialTotal;
      }
    });

    // "outras" são as que não passam pelo custo da peça: só elas descontam do lucro.
    const compras = { filamento: 0, impressora: 0, outras: 0 };
    (despesas || [])
      .filter((d) => Contas.dentroDoPeriodo(d.data, de, ate))
      .forEach((d) => { compras[jaNoCusto(d, impressoras) || "outras"] += totalDaDespesa(d); });
    const totalDespesas = compras.filamento + compras.impressora + compras.outras;

    const lucroVendas = faturamento - custoPecas;

    return {
      faturamento, recebido, entrou, aReceber, custoPecas, lucroVendas,
      totalDespesas, compras,
      lucroPeriodo: lucroVendas - falhas.custoTotal - compras.outras,
      caixa: entrou - totalDespesas,
      margemMedia: Contas.margem(faturamento, lucroVendas),
      ticketMedio: vendas > 0 ? faturamento / vendas : 0,
      vendas, pecasVendidas, pesoVendido,
      guardado, falhas,
      // Bloco de uso pessoal: não entra no faturamento nem no lucro.
      pessoal: {
        pecas: pecasPessoais,
        pesoG: pesoPessoal,
        custoMaterial: materialPessoal,
        custoTotal: custoPessoal,
        pctDoFilamento: pesoTotal > 0 ? (pesoPessoal / pesoTotal) * 100 : 0,
      },
      // Conferência: o custo que a calculadora informou x o material de verdade.
      conferencia: {
        custoInformado: custoPecas,
        custoMaterialReal: custoMaterialVendas,
        pctMaterial: custoPecas > 0 ? (custoMaterialVendas / custoPecas) * 100 : 0,
        outrosCustos: custoPecas - custoMaterialVendas,
      },
      pesoTotal,
      registros: noPeriodo.length,
    };
  }

  /**
   * Mesmo período, mesma duração, imediatamente antes — é assim que a
   * planilha compara. Devolve os dois conjuntos e a variação de cada um.
   */
  function comparativo(registros, despesas, rolos, de, ate, impressoras, pagamentos) {
    const atual = indicadores(registros, despesas, rolos, de, ate, impressoras, pagamentos);
    if (!de || !ate) return { atual, anterior: null, variacao: {} };

    const dia = 86400000;
    const inicio = new Date(de + "T00:00:00").getTime();
    const fim = new Date(ate + "T00:00:00").getTime();
    const duracao = fim - inicio + dia;
    const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

    const anterior = indicadores(registros, despesas, rolos, iso(inicio - duracao), iso(inicio - dia), impressoras, pagamentos);

    const varia = (a, b) => (b === 0 ? null : ((a - b) / Math.abs(b)) * 100);
    return {
      atual, anterior,
      variacao: {
        faturamento: varia(atual.faturamento, anterior.faturamento),
        totalDespesas: varia(atual.totalDespesas, anterior.totalDespesas),
        lucroVendas: varia(atual.lucroVendas, anterior.lucroVendas),
        lucroPeriodo: varia(atual.lucroPeriodo, anterior.lucroPeriodo),
        caixa: varia(atual.caixa, anterior.caixa),
      },
    };
  }

  /** Um fechamento por mês dentro do período, só dos meses com lançamento. */
  function resumoMensal(registros, despesas, rolos, de, ate, impressoras, pagamentos) {
    const datas = [...(registros || []).filter(Impressoes.vale), ...(despesas || []), ...(pagamentos || []).filter((p) => !p.desfeitoEm)]
      .map((x) => x.data).filter((data) => Contas.dentroDoPeriodo(data, de, ate));
    return [...new Set(datas.map((data) => data.slice(0, 7)))].sort().map((mes) => {
      const inicio = `${mes}-01`, fim = `${mes}-31`;
      return { mes, ...indicadores(registros, despesas, rolos,
        de > inicio ? de : inicio, ate && ate < fim ? ate : fim, impressoras, pagamentos) };
    });
  }

  /** Despesas agrupadas por categoria, da maior para a menor. */
  function despesasPorCategoria(despesas, de, ate) {
    const mapa = new Map();
    (despesas || [])
      .filter((d) => Contas.dentroDoPeriodo(d.data, de, ate))
      .forEach((d) => {
        const cat = d.categoria || "Sem categoria";
        mapa.set(cat, (mapa.get(cat) || 0) + totalDaDespesa(d));
      });
    return [...mapa.entries()].map(([categoria, valor]) => ({ categoria, valor }))
      .sort((a, b) => b.valor - a.valor);
  }

  /**
   * Cada produto vendido no período, do que mais lucrou para o que menos.
   * O lucro por hora usa só as vendas com tempo guardado, e "comTempo" diz
   * quantas foram. Sem nenhuma, ele é null: não dá para saber.
   */
  function ranking(registros, produtos, rolos, de, ate) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const cadastro = new Map((produtos || []).map((p) => [p.id, p]));
    const linhas = new Map();
    (registros || [])
      .filter((r) => r.tipo === "venda" && Impressoes.vale(r) && Contas.dentroDoPeriodo(r.data, de, ate))
      .forEach((reg) => {
        const t = Impressoes.totaisDoRegistro(reg, mapa);
        const chave = reg.produtoId || reg.produtoNome || "—";
        const produto = cadastro.get(reg.produtoId);
        const minutos = Impressoes.minutosDoRegistro(reg, produto);
        const atual = linhas.get(chave) || { nome: (produto && produto.nome) || reg.produtoNome || "—",
          qtd: 0, valor: 0, lucro: 0, vendas: 0, comTempo: 0, minutos: 0, lucroComTempo: 0 };
        atual.vendas++;
        if (minutos > 0) { atual.comTempo++; atual.minutos += minutos; atual.lucroComTempo += t.lucro; }
        atual.qtd += t.qtd;
        atual.valor += t.valorTotal;
        atual.lucro += t.lucro;
        linhas.set(chave, atual);
      });
    return [...linhas.values()]
      .map((l) => ({ ...l, margem: Contas.margem(l.valor, l.lucro), lucroUnit: l.lucro / l.qtd, lucroHora: porHora([l]).lucroHora }))
      .sort((a, b) => b.lucro - a.lucro);
  }

  /** Junta as linhas do ranking: quanto rende uma hora de impressora ligada. */
  function porHora(linhas) {
    const soma = (campo) => linhas.reduce((s, l) => s + l[campo], 0);
    const minutos = soma("minutos");
    return { vendas: soma("vendas"), comTempo: soma("comTempo"), minutos,
             lucroHora: minutos > 0 ? soma("lucroComTempo") / (minutos / 60) : null };
  }

  /**
   * De cada impressão lançada, quantas falharam. Um registro é uma impressão,
   * com uma peça ou com a mesa cheia. Vender peça de um lote pronto não é outra. Peça de duas cores conta nos dois filamentos.
   * @returns {{total, produtos: Array, filamentos: Array}} cada linha com
   *   {nome, impressoes, falhas, pct}; as listas só trazem quem já falhou
   */
  function taxaDeFalha(registros, produtos, rolos, de, ate) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const cadastro = new Map((produtos || []).map((p) => [p.id, p]));
    const total = { impressoes: 0, falhas: 0, pesoG: 0, custoTotal: 0, minutos: 0 };
    const porProduto = new Map(), porFilamento = new Map();
    const conta = (linhas, chave, nome, falhou) => {
      const l = linhas.get(chave) || { nome, impressoes: 0, falhas: 0 };
      l.impressoes++;
      if (falhou) l.falhas++;
      linhas.set(chave, l);
    };
    (registros || []).filter((r) => Impressoes.vale(r) && !r.origemId && Contas.dentroDoPeriodo(r.data, de, ate)).forEach((reg) => {
      const falhou = reg.tipo === "falha";
      const produto = cadastro.get(reg.produtoId);
      total.impressoes++;
      if (falhou) {
        const t = Impressoes.totaisDoRegistro(reg, mapa);
        total.falhas++; total.pesoG += t.pesoTotalG; total.custoTotal += t.custoTotal;
        total.minutos += Impressoes.minutosDoRegistro(reg, produto);
      }
      conta(porProduto, reg.produtoId || reg.produtoNome || "—", (produto && produto.nome) || reg.produtoNome || "—", falhou);
      const tipos = new Map(Impressoes.filamentosDe(reg).map((f) => mapa.get(f.roloId)).filter(Boolean)
        .map((r) => [Filamentos.chaveDoTipo(r), Filamentos.nomeDoTipo(r)]));
      tipos.forEach((nome, chave) => conta(porFilamento, chave, nome, falhou));
    });
    const linhas = (m) => [...m.values()].filter((l) => l.falhas > 0)
      .map((l) => ({ ...l, pct: (l.falhas / l.impressoes) * 100 }))
      .sort((a, b) => b.pct - a.pct || b.falhas - a.falhas);
    return { total: { ...total, pct: total.impressoes ? (total.falhas / total.impressoes) * 100 : 0 },
             produtos: linhas(porProduto), filamentos: linhas(porFilamento) };
  }

  return { totalDaDespesa, jaNoCusto, indicadores, comparativo, resumoMensal, despesasPorCategoria, ranking, porHora, taxaDeFalha };
})();
