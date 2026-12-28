/* =========================================================================
   Calcula.AI — impressoes/regras.js
   Regras do registro de impressão: o que ele gastou, custou e rendeu.
   Puro: sem DOM e sem storage. O registro consome gramas de um ou mais
   rolos, o rolo define o custo por grama, e esse custo volta para o produto
   e para o fechamento do período.

   Tipos de registro: "venda", "pessoal", "guardado" (pronta, ainda não
   vendida) e "falha". Registro com desfeitoEm não vale em conta nenhuma: fica
   só para o histórico do rolo.

   O registro "guardado" é um lote de peças prontas. Vender parte dele não mexe
   no lote: entra outro registro, com origemId apontando para ele e sem
   filamento (esse já saiu do rolo quando o lote foi impresso). Quanto resta no
   lote é sempre uma conta, então dois aparelhos podem vender ao mesmo tempo.
   ========================================================================= */

const Impressoes = (() => {

  /**
   * Uma impressão pode usar mais de um filamento (peça de duas cores, por
   * exemplo). O formato novo guarda uma lista; registros antigos tinham um
   * rolo só, e continuam valendo.
   */
  function filamentosDe(reg) {
    if (Array.isArray(reg.filamentos) && reg.filamentos.length) return reg.filamentos;
    if (reg.roloId) return [{ roloId: reg.roloId, pesoUnitG: Contas.num(reg.pesoUnitG) }];
    return [];
  }

  /** O registro entra nas contas? O que foi desfeito, não. */
  function vale(reg) { return !reg.desfeitoEm; }

  /** Gramas que um registro tirou de um rolo, já contando a quantidade. */
  function gramasDoRolo(reg, roloId) { return vale(reg) ? gramasLancadas(reg, roloId) : 0; }

  /** O mesmo, mas também para registro desfeito: é o que o extrato mostra. */
  function gramasLancadas(reg, roloId) {
    const qtd = Contas.quantidade(reg);
    return filamentosDe(reg)
      .filter((f) => f.roloId === roloId)
      .reduce((s, f) => s + Contas.num(f.pesoUnitG) * qtd, 0);
  }

  /**
   * Fecha a conta de um registro. "Uso pessoal" não gera receita nem lucro:
   * entra só como consumo de filamento e custo, igual na planilha.
   * @param {object} reg    registro de impressão
   * @param {*} rolos       lista, Map ou um rolo só — para o custo do material
   */
  function totaisDoRegistro(reg, rolos) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const qtd = Contas.quantidade(reg);
    const fils = filamentosDe(reg);

    // Peça que saiu de um lote pronto traz o peso e o material de lá.
    const doLote = Boolean(reg.origemId);
    const pesoUnitG = doLote ? Contas.num(reg.pesoUnitG) : fils.reduce((s, f) => s + Contas.num(f.pesoUnitG), 0);
    const pesoTotalG = pesoUnitG * qtd;
    // O custo do dia fica guardado no registro. Sem ele, vale o do rolo hoje.
    const custoG = (f) => (f.custoG === undefined ? Filamentos.custoPorGrama(mapa.get(f.roloId)) : Contas.num(f.custoG));
    const custoMaterialUnit = doLote ? Contas.num(reg.custoMaterialUnit)
      : fils.reduce((s, f) => s + Contas.num(f.pesoUnitG) * custoG(f), 0);
    const custoMaterialTotal = custoMaterialUnit * qtd;

    // Custo unitário cheio: o que veio da calculadora quando o produto foi
    // cadastrado. Sem ele, usa ao menos o custo do material.
    const custoUnit = Contas.num(reg.custoUnit) || custoMaterialUnit;
    const custoTotal = custoUnit * qtd;

    const venda = reg.tipo === "venda";
    const precoUnit = venda ? Contas.num(reg.precoUnit) : 0;
    const valorTotal = precoUnit * qtd;
    const lucro = venda ? valorTotal - custoTotal : 0;
    const margem = Contas.margem(valorTotal, lucro);

    return { qtd, pesoUnitG, pesoTotalG, custoMaterialUnit, custoMaterialTotal,
             custoUnit, custoTotal, precoUnit, valorTotal, lucro, margem,
             filamentos: fils };
  }

  /** Quanto da venda já entrou. "Parcial" sem valor informado conta como nada. */
  function recebidoDe(reg, valorTotal) {
    if (reg.statusPagamento === "pago") return valorTotal;
    if (reg.statusPagamento !== "parcial") return 0;
    return Math.min(valorTotal, Math.max(0, Contas.num(reg.valorRecebido)));
  }

  // ---------------------------------------------------------- Peças prontas

  /** Quantas peças já saíram de cada lote. @returns {Map<loteId, qtd>} */
  function saidasDosLotes(registros) {
    const saidas = new Map();
    (registros || []).filter((r) => r.origemId && vale(r))
      .forEach((r) => saidas.set(r.origemId, (saidas.get(r.origemId) || 0) + Contas.quantidade(r)));
    return saidas;
  }

  /** Peças que ainda estão no lote. Negativo: venderam mais do que havia. */
  function restaNoLote(lote, saidas) { return Contas.quantidade(lote) - (saidas.get(lote.id) || 0); }

  /**
   * O registro da venda de parte de um lote. Custo e peso são os do lote,
   * congelados; a data é a da venda.
   * @param {Object} o {data, qtd, precoUnit, cliente, clienteId, statusPagamento, valorRecebido}
   */
  function vendaDoLote(lote, o, rolos) {
    const t = totaisDoRegistro(lote, rolos);
    return {
      data: o.data, tipo: "venda", origemId: lote.id,
      cliente: o.cliente || "", ...(o.clienteId ? { clienteId: o.clienteId } : {}),
      produtoId: lote.produtoId || "", produtoNome: lote.produtoNome || "", filamentos: [],
      pesoUnitG: t.pesoUnitG, custoMaterialUnit: t.custoMaterialUnit, custoUnit: t.custoUnit,
      ...(lote.tempoMin ? { tempoMin: lote.tempoMin } : {}),   // para o lucro por hora
      qtd: Math.max(1, Math.round(Contas.num(o.qtd))), precoUnit: Math.max(0, Contas.num(o.precoUnit)),
      statusPagamento: o.statusPagamento || "pendente",
      ...(o.statusPagamento === "parcial" ? { valorRecebido: Math.max(0, Contas.num(o.valorRecebido)) } : {}),
    };
  }

  /**
   * Minutos de impressora do registro. O tempo por peça fica guardado no dia.
   * Registro antigo não tem: usa o do produto, se ele já veio de uma peça
   * fatiada. Zero quer dizer que ninguém sabe, e não que foi de graça.
   */
  function minutosDoRegistro(reg, produto) {
    const doProduto = reg.tipo === "falha" ? 0 : produto && produto.tempoMin;
    return Contas.num(reg.tempoMin === undefined ? doProduto : reg.tempoMin) * Contas.quantidade(reg);
  }

  /** Custo médio de um produto, pela média das impressões já feitas. */
  function custoMedioDoProduto(produtoId, registros, rolos) {
    if (!produtoId) return 0;
    const mapa = Filamentos.mapaDeRolos(rolos);
    const usos = (registros || []).filter((r) => r.produtoId === produtoId && vale(r) && r.tipo !== "falha" && !r.origemId);
    if (!usos.length) return 0;
    const soma = usos.reduce((s, reg) => s + totaisDoRegistro(reg, mapa).custoUnit, 0);
    return soma / usos.length;
  }

  /**
   * Custo que vale hoje para o produto. Se você corrigiu o custo, ou ele veio
   * de uma peça fatiada, é esse; senão, a média das impressões já feitas.
   */
  function custoDoProduto(p, registros, rolos) {
    const doCadastro = Contas.num(p.custoMedio);
    if (doCadastro && (p.custoDesde || p.tempoMin)) return doCadastro;
    return custoMedioDoProduto(p.id, registros, rolos) || doCadastro;
  }

  /**
   * Guarda em cada filamento o custo por grama do dia. Linha que já tinha o
   * mesmo rolo fica com o custo antigo: corrigir as gramas não reescreve o preço.
   * @param {Array} [antes] filamentos do registro antes da edição
   */
  function congelarCusto(filamentos, rolos, antes) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    return filamentos.map((f) => {
      const velho = (antes || []).find((a) => a.roloId === f.roloId && a.custoG !== undefined);
      if (velho) return { ...f, custoG: velho.custoG };
      return mapa.has(f.roloId) ? { ...f, custoG: Filamentos.custoPorGrama(mapa.get(f.roloId)) } : f;
    });
  }

  /**
   * Quanto cada peça do produto gasta, por rolo: do cadastro, se ele veio
   * fatiado, ou da última impressão que deu certo.
   * @returns {Array<{roloId, pesoUnitG}>} vazio quando ninguém sabe
   */
  function receita(p, registros) {
    const limpa = (lista) => lista.map((f) => ({ roloId: f.roloId, pesoUnitG: Contas.num(f.pesoUnitG) })).filter((f) => f.pesoUnitG > 0);
    if (Array.isArray(p.filamentos) && p.filamentos.length) return limpa(p.filamentos);
    const ultima = !p.id ? null : (registros || [])
      .filter((r) => r.produtoId === p.id && vale(r) && r.tipo !== "falha" && filamentosDe(r).length)
      .reduce((a, r) => (!a || (r.data || "") >= (a.data || "") ? r : a), null);
    if (ultima) return limpa(filamentosDe(ultima));
    return p.pesoG > 0 ? [{ roloId: "", pesoUnitG: Contas.num(p.pesoG) }] : [];
  }

  /**
   * O registro que o botão "Imprimi" grava. As gramas são as da mesa inteira.
   * Falha vira um registro só, com o que saiu do rolo até parar.
   * @param {Object} o {produto, data, destino, pecas, linhas: [{roloId, gramas}],
   *                    custoUnit, precoUnit, cliente, clienteId, pago, parte (0 a 1), motivo,
   *                    pedidoId, itemId, detalhe} os três últimos quando é para um pedido
   */
  function montar(o, rolos) {
    const falhou = o.destino === "falha";
    const pecas = Math.max(1, Math.round(Contas.num(o.pecas)));
    const divide = falhou ? 1 : pecas;
    const filamentos = congelarCusto(o.linhas.filter((l) => l.roloId && Contas.num(l.gramas) > 0)
      .map((l) => ({ roloId: l.roloId, pesoUnitG: Contas.num(l.gramas) / divide })), rolos);
    const venda = o.destino === "venda";
    const tempoMin = Contas.num(o.produto.tempoMin) * (falhou ? pecas * o.parte : 1);
    return {
      data: o.data, tipo: o.destino, cliente: venda ? o.cliente || "" : "",
      ...(venda && o.clienteId ? { clienteId: o.clienteId } : {}),
      ...(o.pedidoId ? { pedidoId: o.pedidoId, itemId: o.itemId } : {}),
      ...(o.detalhe ? { detalhe: o.detalhe } : {}),
      produtoId: o.produto.id, produtoNome: o.produto.nome, filamentos, qtd: divide,
      custoUnit: Math.round(Contas.num(o.custoUnit) * (falhou ? pecas * o.parte : 1) * 100) / 100,
      precoUnit: venda ? Math.max(0, Contas.num(o.precoUnit)) : 0,
      statusPagamento: venda ? (o.pago ? "pago" : "pendente") : o.destino === "guardado" ? "pendente" : "pago",
      ...(tempoMin > 0 ? { tempoMin: Math.round(tempoMin * 100) / 100 } : {}),
      ...(falhou ? { pecas, parte: o.parte, motivo: o.motivo || "" } : {}),
    };
  }

  return { filamentosDe, vale, gramasDoRolo, gramasLancadas, totaisDoRegistro, recebidoDe, minutosDoRegistro,
           saidasDosLotes, restaNoLote, vendaDoLote, custoMedioDoProduto, custoDoProduto, congelarCusto, receita, montar };
})();
