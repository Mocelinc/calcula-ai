/* =========================================================================
   Calcula.AI — impressoes/regras.js
   Regras do registro de impressão: o que ele gastou, custou e rendeu.
   Puro: sem DOM e sem storage. O registro consome gramas de um ou mais
   rolos, o rolo define o custo por grama, e esse custo volta para o produto
   e para o fechamento do período.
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

  /** Gramas que um registro tirou de um rolo, já contando a quantidade. */
  function gramasDoRolo(reg, roloId) {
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

    const pesoUnitG = fils.reduce((s, f) => s + Contas.num(f.pesoUnitG), 0);
    const pesoTotalG = pesoUnitG * qtd;
    const custoMaterialUnit = fils.reduce((s, f) => s + Contas.num(f.pesoUnitG) * Filamentos.custoPorGrama(mapa.get(f.roloId)), 0);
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

  /** Custo médio de um produto, pela média dos registros já feitos. */
  function custoMedioDoProduto(produtoId, registros, rolos) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const usos = (registros || []).filter((r) => r.produtoId === produtoId);
    if (!usos.length) return 0;
    const soma = usos.reduce((s, reg) => s + totaisDoRegistro(reg, mapa).custoUnit, 0);
    return soma / usos.length;
  }

  return { filamentosDe, gramasDoRolo, totaisDoRegistro, custoMedioDoProduto };
})();
