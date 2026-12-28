/* =========================================================================
   Calcula.AI — resultados/csv.js
   Os dados do período em CSV, para abrir no Excel ou no Google Planilhas.
   Puro: recebe listas, devolve o texto do arquivo. As contas vêm das mesmas
   funções do painel, então a soma da planilha é o número da tela.
   ========================================================================= */

const Csv = (() => {

  /** Número com vírgula, e vazio quando não há o que dizer. */
  function numero(v, casas = 2) {
    if (v === null || v === undefined) return "";
    const n = Math.round(v * 10 ** casas) / 10 ** casas;
    return String(n || 0).replace(".", ",");
  }

  /** De aaaa-mm-dd para dd/mm/aaaa. */
  function data(iso) { return (iso || "").split("-").reverse().join("/"); }

  /**
   * Texto digitado. Começar com = + - ou @ faria a planilha ler como fórmula,
   * e o apóstrofo na frente diz que é só texto.
   */
  function texto(t) { return String(t || "").replace(/^(?=[=+\-@\t\r])/, "'"); }

  /** Ponto e vírgula e BOM: é assim que o Excel em português abre direto. */
  function montar(colunas, linhas) {
    const celula = (v) => (/[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    return "\uFEFF" + [colunas, ...linhas].map((l) => l.map((v) => celula(String(v))).join(";")).join("\r\n") + "\r\n";
  }

  const TIPO = { venda: "Venda", pessoal: "Uso pessoal", guardado: "Ainda não vendi", falha: "Falhou" };
  const PAGAMENTO = { pago: "Pago", parcial: "Parcial", pendente: "Pendente" };
  const porData = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0);

  function impressoes(registros, produtos, rolos, de, ate) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const cadastro = new Map((produtos || []).map((p) => [p.id, p]));
    return montar(
      ["Data", "Tipo", "Cliente", "Produto", "Quantidade", "Filamentos", "Gramas", "Tempo (h)", "Custo", "Valor", "Lucro", "Recebido", "Pagamento"],
      (registros || []).filter((r) => Impressoes.vale(r) && Contas.dentroDoPeriodo(r.data, de, ate)).sort(porData).map((r) => {
        const t = Impressoes.totaisDoRegistro(r, mapa);
        const p = cadastro.get(r.produtoId);
        const venda = r.tipo === "venda";
        const minutos = Impressoes.minutosDoRegistro(r, p);
        const nomes = t.filamentos.map((f) => (mapa.get(f.roloId) || {}).nome).filter(Boolean);
        return [data(r.data), TIPO[r.tipo] || "Uso pessoal", texto(r.cliente), texto((p && p.nome) || r.produtoNome), numero(t.qtd),
          texto([...new Set(nomes)].join(" + ")), numero(t.pesoTotalG), minutos ? numero(minutos / 60) : "", numero(t.custoTotal),
          ...(venda ? [numero(t.valorTotal), numero(t.lucro), numero(Resultados.recebidoDe(r, t.valorTotal)), PAGAMENTO[r.statusPagamento] || ""] : ["", "", "", ""])];
      }));
  }

  /** @param {Array} linhas de Resultados.ranking */
  function produtos(linhas) {
    return montar(
      ["Produto", "Vendidas", "Valor vendido", "Lucro", "Lucro por unidade", "Margem (%)", "Lucro por hora", "Vendas", "Vendas com tempo", "Horas"],
      linhas.map((l) => [texto(l.nome), numero(l.qtd), numero(l.valor), numero(l.lucro), numero(l.lucroUnit), numero(l.margem, 1),
        numero(l.lucroHora), l.vendas, l.comTempo, l.minutos ? numero(l.minutos / 60) : ""]));
  }

  function despesas(lista, impressoras, de, ate) {
    return montar(
      ["Data", "Descrição", "Categoria", "Fornecedor", "Quantidade", "Valor unitário", "Total", "Desconta do lucro"],
      (lista || []).filter((d) => Contas.dentroDoPeriodo(d.data, de, ate)).sort(porData).map((d) => [data(d.data), texto(d.descricao),
        texto(d.categoria), texto(d.fornecedor), numero(Contas.quantidade(d)), numero(Contas.num(d.valorUnit)), numero(Resultados.totalDaDespesa(d)),
        Resultados.jaNoCusto(d, impressoras) ? "Não, já está no custo da peça" : "Sim"]));
  }

  /** @param {Array} meses de Resultados.resumoMensal */
  function meses(meses) {
    return montar(
      ["Mês", "Vendido", "Custo das peças", "Falhas", "Outras despesas", "Lucro", "Recebido", "Pago", "Caixa", "Filamento (g)"],
      meses.map((m) => [m.mes.split("-").reverse().join("/"), ...[m.faturamento, m.custoPecas, m.falhas.custoTotal, m.compras.outras,
        m.lucroPeriodo, m.recebido, m.totalDespesas, m.caixa, m.pesoTotal].map((v) => numero(v))]));
  }

  return { impressoes, produtos, despesas, meses };
})();
