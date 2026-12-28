/* =========================================================================
   Calcula.AI — resultados/regras.js
   O fechamento do período: faturamento, despesas, lucro e comparações.
   Puro: sem DOM e sem storage — recebe listas, devolve números.
   ========================================================================= */

const Resultados = (() => {

  function totalDaDespesa(d) { return Contas.num(d.valorUnit) * Contas.quantidade(d); }

  /**
   * Os números do painel, no período escolhido. Mesma lógica da planilha:
   * uso pessoal fica fora do faturamento, e o resultado líquido desconta
   * as despesas lançadas no mesmo período.
   */
  function indicadores(registros, despesas, rolos, de, ate) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const saidas = Impressoes.saidasDosLotes(registros);
    const pedidosVendidos = new Set();         // pedido com vários itens é uma venda só
    const noPeriodo = (registros || []).filter((r) => Impressoes.vale(r) && Contas.dentroDoPeriodo(r.data, de, ate));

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
        const entrou = Impressoes.recebidoDe(reg, t.valorTotal);
        recebido += entrou;
        aReceber += t.valorTotal - entrou;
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

    const totalDespesas = (despesas || [])
      .filter((d) => Contas.dentroDoPeriodo(d.data, de, ate))
      .reduce((s, d) => s + totalDaDespesa(d), 0);

    const lucroVendas = faturamento - custoPecas;

    return {
      faturamento, recebido, aReceber, custoPecas, lucroVendas,
      totalDespesas,
      resultadoLiquido: lucroVendas - totalDespesas,
      margemMedia: Contas.margem(faturamento, lucroVendas),
      ticketMedio: vendas > 0 ? faturamento / vendas : 0,
      vendas, pecasVendidas, pesoVendido,
      guardado, falhas,
      // Bloco de uso pessoal: não entra no faturamento nem no resultado.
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
  function comparativo(registros, despesas, rolos, de, ate) {
    const atual = indicadores(registros, despesas, rolos, de, ate);
    if (!de || !ate) return { atual, anterior: null, variacao: {} };

    const dia = 86400000;
    const inicio = new Date(de + "T00:00:00").getTime();
    const fim = new Date(ate + "T00:00:00").getTime();
    const duracao = fim - inicio + dia;
    const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

    const anterior = indicadores(registros, despesas, rolos, iso(inicio - duracao), iso(inicio - dia));

    const varia = (a, b) => (b === 0 ? null : ((a - b) / Math.abs(b)) * 100);
    return {
      atual, anterior,
      variacao: {
        faturamento: varia(atual.faturamento, anterior.faturamento),
        totalDespesas: varia(atual.totalDespesas, anterior.totalDespesas),
        lucroVendas: varia(atual.lucroVendas, anterior.lucroVendas),
        resultadoLiquido: varia(atual.resultadoLiquido, anterior.resultadoLiquido),
      },
    };
  }

  /** Um resumo por mês dentro do período, como na aba Dashboard. */
  function resumoMensal(registros, despesas, rolos, de, ate) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const meses = new Map();

    const garante = (chave) => {
      if (!meses.has(chave)) meses.set(chave, { mes: chave, receitas: 0, custoPecas: 0, despesas: 0, filamentoG: 0 });
      return meses.get(chave);
    };

    (registros || []).filter((r) => Impressoes.vale(r) && Contas.dentroDoPeriodo(r.data, de, ate)).forEach((reg) => {
      const m = garante(reg.data.slice(0, 7));
      const t = Impressoes.totaisDoRegistro(reg, mapa);
      if (!reg.origemId) m.filamentoG += t.pesoTotalG;
      if (reg.tipo === "venda") { m.receitas += t.valorTotal; m.custoPecas += t.custoTotal; }
    });

    (despesas || []).filter((d) => Contas.dentroDoPeriodo(d.data, de, ate)).forEach((d) => {
      garante(d.data.slice(0, 7)).despesas += totalDaDespesa(d);
    });

    return [...meses.values()]
      .map((m) => ({ ...m, resultado: m.receitas - m.custoPecas - m.despesas }))
      .sort((a, b) => (a.mes < b.mes ? -1 : 1));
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

  /** Produtos que mais deram lucro no período. */
  function ranking(registros, produtos, rolos, de, ate) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const nomes = new Map((produtos || []).map((p) => [p.id, p.nome]));
    const linhas = new Map();
    (registros || [])
      .filter((r) => r.tipo === "venda" && Impressoes.vale(r) && Contas.dentroDoPeriodo(r.data, de, ate))
      .forEach((reg) => {
        const t = Impressoes.totaisDoRegistro(reg, mapa);
        const chave = reg.produtoId || reg.produtoNome || "—";
        const atual = linhas.get(chave) || { nome: nomes.get(reg.produtoId) || reg.produtoNome || "—", qtd: 0, valor: 0, lucro: 0 };
        atual.qtd += t.qtd;
        atual.valor += t.valorTotal;
        atual.lucro += t.lucro;
        linhas.set(chave, atual);
      });
    return [...linhas.values()]
      .map((l) => ({ ...l, margem: Contas.margem(l.valor, l.lucro) }))
      .sort((a, b) => b.lucro - a.lucro);
  }

  return { totalDaDespesa, indicadores, comparativo, resumoMensal, despesasPorCategoria, ranking };
})();
