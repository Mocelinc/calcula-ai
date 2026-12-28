/* =========================================================================
   Calcula.AI — calculadora/resultado.js
   O painel de resultados: dispara o cálculo, escreve os números na tela,
   monta a composição do preço (barra empilhada + lista, sem biblioteca)
   e o texto do "Copiar orçamento".
   Todo mundo chega aqui por UI.recalc().
   Público: UI.Result.{ bind, recalcular, ultimo }
   ========================================================================= */

UI.Result = (() => {
  const el = UI.el;
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const formatGramas = Formato.gramas;
  const formatTempo = Formato.tempo;

  let lastResult = null;

  function recalcular() {
    const input = UI.Calc.entrada();
    const r = Calculator.calcular(input);
    lastResult = r;

    el.outPrecoUnitario.textContent = Formato.moeda(r.precoFinal);

    if (input.precoMarketeiro) {
      el.outPrecoMarketeiro.hidden = false;
      el.outPrecoMarketeiro.textContent = `sem arredondar ${Formato.moeda(r.precoSugerido)}`;
    } else {
      el.outPrecoMarketeiro.hidden = true;
    }

    el.outQtdLabel.textContent = r.quantidade;
    el.outTotalQtd.textContent = Formato.moeda(r.precoTotalQtd);
    UI.Calc.syncLote();

    el.pesoTotalDisplay.textContent = formatGramas(r.pesoTotalG);
    el.outCustoTotal.textContent = Formato.moeda(r.custoAjustado);
    // Lucro do preço que aparece na tela (com ou sem arredondamento).
    el.outLucroUnitario.textContent = Formato.moeda(r.lucroFinal);
    el.outTempoTotal.textContent = formatTempo(r.tempoImpressaoH);
    el.outPesoTotalStat.textContent = formatGramas(r.pesoTotalG);

    UI.Printers.hint();
    updateInsightCallout(r);
    renderComposicao(r);

    Storage.saveSettings({
      valorKwh: input.valorKwh,
      valorHora: input.valorHoraTrabalho,
      prepMinutos: input.prepMinutos,
      custoEmbalagem: input.custoEmbalagem,
      custosExtras: input.custosExtras,
      markup: input.markupPct,
    });
  }

  /** Quantas peças como essa pagam o investimento na impressora. */
  function updateInsightCallout(r) {
    const machine = UI.Printers.atual();
    if (machine && machine.valorCompra > 0 && r.lucroUnitario > 0) {
      const pecas = Math.ceil(machine.valorCompra / r.lucroUnitario);
      el.insightCallout.hidden = false;
      el.insightCallout.textContent = `Com esse lucro, ${pecas} peça${pecas === 1 ? "" : "s"} como essa pagam sua ${machine.nome}.`;
    } else {
      el.insightCallout.hidden = true;
    }
  }

  /**
   * Uma barra empilhada mostra a proporção de cada parte no preço; a lista
   * logo abaixo dá os valores. Cores pelas variáveis --chart-* do tema.
   */
  function renderComposicao(r) {
    const moeda = Formato.moeda;
    const ajusteFalha = Math.max(0, r.custoAjustado - r.custoBase);
    const operacional = r.custoMaoDeObra + r.custoEmbalagem + r.custosExtras + ajusteFalha;
    const lucro = Math.max(0, r.lucroFinal);

    const partes = [
      { rotulo: "Filamento", valor: r.custoFilamento, cor: "var(--chart-filamento)" },
      { rotulo: "Energia", valor: r.custoEnergia, cor: "var(--chart-energia)" },
      { rotulo: "Depreciação", valor: r.custoDepreciacao, cor: "var(--chart-depreciacao)" },
      { rotulo: "Mão de obra e extras", valor: operacional, cor: "var(--chart-operacional)" },
      { rotulo: "Seu lucro", valor: lucro, cor: "var(--chart-lucro)" },
    ];
    const total = partes.reduce((s, p) => s + p.valor, 0);

    $("composicaoBarra").innerHTML = total > 0
      ? partes.filter((p) => p.valor > 0).map((p) =>
          `<i style="flex-grow:${p.valor.toFixed(4)};background:${p.cor}" title="${p.rotulo}: ${moeda(p.valor)}"></i>`).join("")
      : "";

    // Detalhe: cada filamento na sua linha, os custos e, por fim, o lucro.
    const linha = (rotulo, valor, cor, classe = "") => `
      <li class="${classe}">
        <span class="label">${cor ? `<i class="dot" style="background:${cor}"></i>` : ""}${rotulo}</span>
        <span class="value">${moeda(valor)}</span>
      </li>`;

    const fils = r.materiaisDetalhe.filter((m) => m.pesoG > 0 || r.materiaisDetalhe.length === 1);
    let html = fils.map((m) =>
      linha(`${escapeHtml(m.nome)} <small>${formatGramas(m.pesoG)}</small>`, m.custo, "var(--chart-filamento)")).join("");
    html += linha("Energia", r.custoEnergia, "var(--chart-energia)");
    html += linha("Depreciação da máquina", r.custoDepreciacao, "var(--chart-depreciacao)");
    if (r.custoMaoDeObra > 0) html += linha("Mão de obra", r.custoMaoDeObra, "var(--chart-operacional)");
    if (r.custoEmbalagem > 0) html += linha("Embalagem", r.custoEmbalagem, "var(--chart-operacional)");
    if (r.custosExtras > 0) html += linha("Custos extras", r.custosExtras, "var(--chart-operacional)");
    if (ajusteFalha > 0) html += linha("Reserva para falhas", ajusteFalha, "var(--chart-operacional)");
    html += linha("Custo total", r.custoAjustado, "", "subtotal");
    html += linha("Seu lucro", r.lucroFinal, "var(--chart-lucro)", "lucro");

    el.breakdownList.innerHTML = html;
  }

  // -------------------------------------------------- Salvar como produto

  /**
   * Leva o orçamento para o cadastro de produtos com o custo de produção
   * já calculado. O preço de venda não vai junto: ele é decidido na hora
   * de vender, e o valor sugerido aqui fica guardado só como referência.
   */
  function salvarComoProduto() {
    if (!lastResult) return;
    const nome = el.pieceName.value.trim();
    if (!nome) {
      el.pieceName.focus();
      UI.flash("Dê um nome para a peça antes de salvar.");
      return;
    }
    const r = lastResult;

    UI.Produtos.salvarDaCalculadora({
      nome,
      custoUnitario: r.custoAjustado,   // já é por peça, com risco de falha
      pesoG: r.pesoPorPecaG,            // por peça, mesmo no modo lote
      precoSugerido: r.precoFinal,
    });
    UI.flash(`"${nome}" salvo com custo de ${Formato.moeda(r.custoAjustado)}. O preço você define na venda.`);
  }

  /**
   * Leva a peça para um pedido novo, com preço, custo, tempo e gramas. Ela não
   * vira produto: fica só no pedido, até você querer cadastrar.
   */
  function fazerPedido() {
    if (!lastResult) return;
    const nome = el.pieceName.value.trim();
    if (!nome) {
      el.pieceName.focus();
      UI.flash("Dê um nome para a peça antes.");
      return;
    }
    const r = lastResult;
    const rolos = UI.Calc.entrada().materiais;
    UI.Pedido.editar(null, [{
      nome, qtd: r.quantidade, precoUnit: Math.round(r.precoFinal * 100) / 100,
      custoUnit: Math.round(r.custoAjustado * 100) / 100, tempoMin: Math.round(r.tempoImpressaoH / r.divisor * 60),
      filamentos: r.materiaisDetalhe.map((m, i) => ({ roloId: rolos[i].roloId, pesoUnitG: Math.round(m.pesoG * 100) / 100 })).filter((f) => f.pesoUnitG > 0),
    }]);
  }

  // ------------------------------------------------------ Copiar orçamento

  function bind() {
    $("btnSalvarProduto").addEventListener("click", salvarComoProduto);

    $("btnCopyBudget").addEventListener("click", async () => {
      if (!lastResult) return;
      const texto = buildBudgetText(lastResult);
      if (!await UI.copiar(texto, "Orçamento copiado! Cole no WhatsApp do cliente.")) {
        window.prompt("Copie o orçamento abaixo (Ctrl+C):", texto);
      }
    });

    $("btnFazerPedido").addEventListener("click", fazerPedido);
  }

  function buildBudgetText(r) {
    const nome = el.pieceName.value.trim() || "Peça 3D";
    const materiaisLinha = r.materiaisDetalhe
      .filter((m) => m.pesoG > 0)
      .map((m) => `${m.nome} (${formatGramas(m.pesoG)})`)
      .join(", ");
    const linhas = [
      `🧾 Orçamento — ${nome}`,
      `Material: ${materiaisLinha || "-"}`,
      `Quantidade: ${r.quantidade}`,
      `Valor unitário: ${Formato.moeda(r.precoFinal)}`,
    ];
    if (r.quantidade > 1) linhas.push(`Valor total: ${Formato.moeda(r.precoTotalQtd)}`);
    linhas.push("— Gerado com Calcula.AI");
    return linhas.join("\n");
  }

  return { bind, recalcular, ultimo: () => lastResult };
})();
