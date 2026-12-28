/* =========================================================================
   Calcula.AI — calculadora/entrada.js
   As entradas da calculadora: tempo (horas e minutos), margem de lucro,
   perda por falha, quantidade, modo de lote e o botão de limpar. Monta o objeto que vai
   para o Calculator; quem exibe o resultado é ui/result.js.
   Público: UI.Calc.{ bind, start, entrada, syncMarkup, syncLote, tempoHint }
   ========================================================================= */

UI.Calc = (() => {
  const el = UI.el;
  const $ = UI.$;
  const numVal = UI.numVal;

  // ---------------------------------------------------- Tempo (h + min)
  // Dois campos, do jeito que o fatiador mostra ("8h 30m"). Minutos acima
  // de 59 transbordam para a hora seguinte ("2h 75min" vira 3h 15min).

  function lerTempo() {
    const h = Math.max(0, Math.floor(numVal("tempoHoras")));
    const m = Math.max(0, Math.floor(numVal("tempoMinutos")));
    const total = h * 60 + m;
    return { horas: Math.floor(total / 60), minutos: total % 60 };
  }

  function bindTempoField() {
    [el.tempoHoras, el.tempoMinutos].forEach((campo) => {
      campo.addEventListener("input", () => { tempoHint(); UI.recalc(); });
    });
    // Ao sair, acerta os minutos que passaram de 59.
    el.tempoMinutos.addEventListener("blur", () => {
      const { horas, minutos } = lerTempo();
      if (numVal("tempoMinutos") > 59) {
        el.tempoHoras.value = horas;
        el.tempoMinutos.value = minutos;
      }
      tempoHint();
    });
  }

  function tempoHint() {
    const { horas, minutos } = lerTempo();
    el.tempoHint.textContent = horas || minutos
      ? `= ${horas}h ${String(minutos).padStart(2, "0")}min`
      : "Copie do fatiador do jeito que aparece lá.";
  }

  // ------------------------------------------------------- Margem de lucro
  // Chips para os valores comuns; "Outro…" abre o campo livre. O campo
  // numérico é a fonte da verdade — os chips só escrevem nele.

  const FAIXAS = [
    { ate: 30, selo: "selo-esgotado", nome: "Baixa" },
    { ate: 80, selo: "selo-baixo", nome: "Moderada" },
    { ate: 150, selo: "selo-ok", nome: "Saudável" },
    { ate: Infinity, selo: "selo-premium", nome: "Premium" },
  ];

  /** @param {"number"|"chip"|"init"} source */
  function syncMarkup(value, source) {
    const v = Math.max(0, Number.isFinite(value) ? value : 0);
    if (source !== "number") el.markupNumber.value = v;

    let algumChip = false;
    el.markupChips.querySelectorAll(".chip[data-markup]").forEach((chip) => {
      const ativo = parseFloat(chip.dataset.markup) === v;
      chip.classList.toggle("is-active", ativo);
      if (ativo) algumChip = true;
    });
    // Valor fora dos atalhos: o campo livre fica aberto e o "Outro…" aceso.
    const livre = !algumChip || !el.markupLivre.hidden && source === "number";
    el.markupLivre.hidden = !livre;
    el.markupOutro.classList.toggle("is-active", livre);
    el.markupOutro.setAttribute("aria-expanded", String(livre));

    const faixa = FAIXAS.find((f) => v < f.ate);
    el.markupSelo.className = `selo ${faixa.selo}`;
    el.markupSelo.textContent = faixa.nome;
    const ganho = Formato.moeda(v / 100);
    el.markupHint.textContent = `Para cada R$ 1,00 de custo, você ganha ${ganho}.`;
  }

  function bindMarkupControls() {
    el.markupNumber.addEventListener("input", () => {
      syncMarkup(parseFloat(el.markupNumber.value), "number");
      UI.recalc();
    });
    el.markupChips.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      if (chip === el.markupOutro) {
        el.markupLivre.hidden = false;
        el.markupOutro.classList.add("is-active");
        el.markupOutro.setAttribute("aria-expanded", "true");
        el.markupChips.querySelectorAll(".chip[data-markup]").forEach((c) => c.classList.remove("is-active"));
        el.markupNumber.focus();
        el.markupNumber.select();
        return;
      }
      syncMarkup(parseFloat(chip.dataset.markup), "chip");
      UI.recalc();
    });
  }

  function currentMarkupPct() { return numVal("markupNumber"); }

  // ---------------------------------------------------------- Perda por falha

  function syncTaxaFalha(value) {
    const v = Math.max(0, Math.min(90, Number.isFinite(value) ? value : 0));
    el.taxaFalhaNumber.value = v;
  }

  // ---------------------------------------------- Quantidade e modo de lote
  // "por peça": cada peça é uma impressão separada — tempo e peso se repetem.
  // "do lote": as peças saem juntas na mesma mesa — tempo, peso e preparo
  // informados cobrem todas elas e são divididos entre as peças.

  let modoLote = false;

  function bindModoLote() {
    el.modoLoteChips.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      modoLote = chip.dataset.modo === "lote";
      syncLote();
      UI.recalc();
    });
  }

  /** Ajusta rótulos e visibilidade conforme o modo e a quantidade. */
  function syncLote() {
    const qtd = Math.max(1, numVal("quantidadePecas"));

    // Com uma peça só a escolha não muda nada, então nem aparece.
    el.modoLoteRow.hidden = qtd <= 1;

    el.modoLoteChips.querySelectorAll(".chip").forEach((chip) => {
      chip.classList.toggle("is-active", (chip.dataset.modo === "lote") === modoLote);
    });

    el.tempoLabel.textContent = modoLote ? "Tempo de impressão (do lote)" : "Tempo de impressão";
    el.filamentosSubheading.textContent = modoLote ? "Filamentos (do lote)" : "Filamentos";
    el.labelTempoTotal.textContent = modoLote ? "Tempo do lote" : "Tempo";
    el.labelPesoTotal.textContent = modoLote ? "Filamento do lote" : "Filamento";
    el.modoLoteHint.textContent = modoLote
      ? `Filamento, energia, depreciação e preparo divididos entre ${qtd} peças. Embalagem continua por peça.`
      : "Cada peça é uma impressão separada, com tempo e filamento próprios.";
  }

  function bindQuantityStepper() {
    $("btnQtdMinus").addEventListener("click", () => {
      el.quantidadePecas.value = Math.max(1, numVal("quantidadePecas") - 1);
      UI.recalc();
    });
    $("btnQtdPlus").addEventListener("click", () => {
      el.quantidadePecas.value = Math.max(1, numVal("quantidadePecas") + 1);
      UI.recalc();
    });
  }

  // ------------------------------------------------ Entrada para o cálculo

  function entrada() {
    const machine = UI.Printers.atual() || {};
    const tempo = lerTempo();
    return {
      materiais: UI.MaterialRows.ler(),
      tempoHoras: tempo.horas,
      tempoMinutos: tempo.minutos,
      potenciaW: machine.potenciaW || 0,
      valorCompraMaquina: machine.valorCompra || 0,
      vidaUtilHoras: machine.vidaUtilHoras || 0,
      valorKwh: numVal("valorKwh"),
      prepMinutos: numVal("prepMinutos"),
      valorHoraTrabalho: numVal("valorHora"),
      custoEmbalagem: numVal("custoEmbalagem"),
      taxaFalhaPct: numVal("taxaFalhaNumber"),
      custosExtras: numVal("custosExtras"),
      markupPct: currentMarkupPct(),
      quantidade: numVal("quantidadePecas"),
      modoLote,
      precoMarketeiro: el.precoMarketeiro.checked,
    };
  }

  // ---------------------------------------------------- Limpar e atalhos

  function bindReset() {
    $("btnReset").addEventListener("click", () => {
      if (!confirm("Limpar os campos do orçamento atual? Impressoras, filamentos e ajustes não são apagados.")) return;
      $("calcForm").reset();
      el.pieceName.value = "";
      el.tempoHoras.value = "";
      el.tempoMinutos.value = "";
      tempoHint();
      syncMarkup(100, "init");
      syncTaxaFalha(0);
      modoLote = false;
      syncLote();
      UI.MaterialRows.reset();
      UI.showView("calc");
      UI.recalc();
    });
  }

  function bindKeyboardShortcuts() {
    document.addEventListener("keydown", (e) => {
      if (e.altKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        $("btnReset").click();
      }
    });
  }

  /** Estado inicial da tela, depois que os ajustes salvos já foram aplicados. */
  function start() {
    tempoHint();
  }

  function bind() {
    bindTempoField();
    bindMarkupControls();
    bindQuantityStepper();
    bindModoLote();
    bindReset();
    bindKeyboardShortcuts();
  }

  return { bind, start, entrada, syncMarkup, syncLote, tempoHint };
})();
