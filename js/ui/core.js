/* =========================================================================
   Calcula.AI — ui/core.js
   O tronco da interface: cache de elementos, utilidades de formatação,
   navegação entre telas e a inicialização que acorda os outros módulos.

   Os módulos de ui/ pendurados aqui:
     UI.Printers      ui/printers.js       tela Impressoras
     UI.Rolos         ui/rolos.js          tela Estoque (rolos de filamento)
     UI.Produtos      ui/produtos.js       tela Produtos
     UI.Vendas        ui/vendas.js         tela Vendas e impressões
     UI.MaterialRows  ui/material-rows.js  filamentos usados na peça
     UI.Calc          ui/calc.js           entradas da calculadora
     UI.Result        ui/result.js         recálculo, detalhamento e orçamento
     UI.Settings      ui/settings.js       tela Ajustes e backup

   Regra de convivência: um módulo nunca chama função interna de outro.
   Quem precisa recalcular chama UI.recalc().
   ========================================================================= */

const UI = (() => {
  const el = {};
  let flashTimer = null;

  // ---------------------------------------------------------- Utilidades

  function $(id) { return document.getElementById(id); }

  function numVal(id) {
    const v = parseFloat($(id).value);
    return Number.isFinite(v) ? v : 0;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function formatGramas(g) {
    const n = Number.isFinite(g) ? g : 0;
    return `${(Math.round(n * 10) / 10).toString().replace(".", ",")} g`;
  }

  function formatTempo(horasDecimais) {
    const totalMin = Math.round(Math.max(0, horasDecimais) * 60);
    return `${Math.floor(totalMin / 60)}h ${totalMin % 60}min`;
  }

  function cacheElements() {
    [
      "tempoHoras", "tempoMinutos", "tempoHint", "tempoLabel", "machineProfileSelect", "machineHint",
      "materialRows", "pesoTotalDisplay", "filamentosSubheading",
      "modoLoteRow", "modoLoteChips", "modoLoteHint",
      "labelTempoTotal", "labelPesoTotal",
      "valorKwh", "prepMinutos", "valorHora", "custoEmbalagem", "custosExtras",
      "taxaFalhaNumber",
      "markupNumber", "markupChips", "markupOutro", "markupLivre", "markupSelo", "markupHint",
      "quantidadePecas", "precoMarketeiro", "pieceName",
      "outPrecoUnitario", "outPrecoMarketeiro", "outCustoTotal", "outLucroUnitario",
      "outTempoTotal", "outPesoTotalStat", "insightCallout",
      "outQtdLabel", "outTotalQtd", "breakdownList", "copyFeedback",
      "machineList", "materialList",
    ].forEach((id) => { el[id] = $(id); });
  }

  // -------------------------------------------------------------- Período
  // Painel, Vendas e Despesas usam os mesmos atalhos (este mês, mês passado,
  // este ano, tudo, outro período). Datas no fuso de quem está usando.

  function isoLocal(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function intervalo(qual) {
    const hoje = new Date();
    let inicio, fim = hoje;
    if (qual === "mes") inicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    else if (qual === "mes-passado") {
      inicio = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
      fim = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
    } else if (qual === "ano") inicio = new Date(hoje.getFullYear(), 0, 1);
    else inicio = new Date(2000, 0, 1);
    return { de: isoLocal(inicio), ate: isoLocal(fim) };
  }

  /**
   * Liga uma fileira de chips de período aos campos De/Até. "Outro período"
   * só mostra os campos; os outros preenchem e avisam quem precisa.
   * @returns {(qual:string) => void} função para escolher um período
   */
  function ligarPeriodo({ chips, de, ate, livre, aoMudar }) {
    function escolher(qual, avisar = true) {
      chips.querySelectorAll(".chip[data-periodo]").forEach((c) => {
        c.classList.toggle("is-active", c.dataset.periodo === qual);
      });
      livre.hidden = qual !== "outro";
      if (qual !== "outro") {
        const r = intervalo(qual);
        de.value = r.de;
        ate.value = r.ate;
      } else {
        de.focus();
      }
      if (avisar) aoMudar();
    }
    chips.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip[data-periodo]");
      if (chip) escolher(chip.dataset.periodo);
    });
    [de, ate].forEach((campo) => campo.addEventListener("change", aoMudar));
    if (!de.value) escolher("mes", false);
    return escolher;
  }

  // ------------------------------------------------------------ Navegação

  // Delegação no documento inteiro: vale para a barra lateral, para as abas
  // do celular e para os atalhos da tela "Mais".
  function bindNavigation() {
    document.addEventListener("click", (e) => {
      const btn = e.target.closest(".nav-item");
      if (btn && btn.dataset.view) showView(btn.dataset.view);
    });
  }

  /** Cada tela se redesenha ao aparecer — assim nenhuma mostra dado velho. */
  const AO_ABRIR = {
    painel: () => UI.Painel.atualizar(),
    vendas: () => UI.Vendas.atualizar(),
    despesas: () => UI.Despesas.atualizar(),
    produtos: () => UI.Produtos.atualizar(),
    filaments: () => UI.Rolos.atualizar(),
  };

  function showView(viewName) {
    document.querySelectorAll(".view").forEach((view) => {
      view.hidden = view.id !== `view-${viewName}`;
    });
    document.querySelectorAll(".side-nav .nav-item").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.view === viewName);
    });
    if (AO_ABRIR[viewName]) AO_ABRIR[viewName]();
    window.scrollTo({ top: 0 });
  }

  // --------------------------------------------------------------- Avisos

  /** Aviso curto no canto da tela; aparece em qualquer tela. */
  function flash(msg) {
    el.copyFeedback.textContent = msg;
    el.copyFeedback.classList.add("is-visivel");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { el.copyFeedback.classList.remove("is-visivel"); }, 3500);
  }

  /**
   * Ícones de traço reto, no desenho da marca. Herdam a cor do texto, então
   * acompanham os 8 temas. Uso: UI.icone("editar").
   */
  const ICONES = {
    editar: "M4 20h4L19 9l-4-4L4 16z M14 6l4 4",
    excluir: "M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7",
    fechar: "M6 6l12 12 M18 6L6 18",
    foto: "M3 6h5l2-3h4l2 3h5v14H3z M12 9l4 4-4 4-4-4z",
  };
  function icone(nome) {
    return `<svg class="icone" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONES[nome]}"/></svg>`;
  }

  /** Porta de entrada única para "recalcule tudo". */
  function recalc() { UI.Result.recalcular(); }

  /**
   * Relê tudo do zero. Usado quando outro aparelho ou outra aba mexeu em
   * algo enquanto este estava aberto.
   * @param {string[]} colecoes o que mudou
   */
  function recarregarDados(colecoes = []) {
    // Os campos de Ajustes vêm antes: o recálculo lá embaixo grava o que
    // estiver neles, e valor velho na tela desfaria a mudança que chegou.
    if (colecoes.includes("ajustes") || colecoes.includes("negocio")) UI.Settings.applySaved();
    UI.Printers.load();
    UI.Rolos.load();
    UI.Produtos.load();
    UI.Vendas.load();
    UI.Despesas.load();
    UI.Painel.atualizar();
    UI.MaterialRows.refresh();
    recalc();
  }

  // ------------------------------------------------------- Inicialização

  /**
   * Escuta no documento inteiro (e não só no formulário) porque os campos de
   * Ajustes vivem em outra tela, fora do <form> da calculadora.
   */
  function bindLiveRecalculation() {
    document.addEventListener("input", (e) => {
      if (e.target.closest(".profile-item")) return; // listas têm handler próprio
      recalc();
    });
    document.addEventListener("change", (e) => {
      if (e.target.closest(".profile-item")) return;
      recalc();
    });
  }

  function init() {
    cacheElements();

    UI.Printers.load();
    UI.Rolos.load();
    UI.Produtos.load();
    UI.Vendas.load();
    UI.Despesas.load();
    UI.Painel.load();
    UI.MaterialRows.reset();
    UI.Settings.applySaved();
    UI.Calc.start();

    bindNavigation();
    UI.Calc.bind();
    UI.Printers.bind();
    UI.Rolos.bind();
    UI.Produtos.bind();
    UI.Vendas.bind();
    UI.Despesas.bind();
    UI.Painel.bind();
    UI.MaterialRows.bind();
    UI.Result.bind();
    UI.Settings.bind();
    bindLiveRecalculation();

    UI.Settings.mostrarSync();
    recalc();
  }

  return { el, $, numVal, escapeHtml, formatGramas, formatTempo, showView, flash, icone,
           isoLocal, ligarPeriodo,
           recalc, recarregarDados, init };
})();
