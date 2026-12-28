/* =========================================================================
   Calcula.AI — impressoes/imprimi.js
   O botão "Imprimi" do produto e do pedido. As gramas de cada cor já vêm do cadastro ou da
   última impressão, com o rolo sugerido. A pessoa confere e confirma: só aí o
   estoque baixa. Se deu errado, informa até onde foi e o que aconteceu.
   Público: UI.Imprimi.{ bind, abrir }
   ========================================================================= */

UI.Imprimi = (() => {
  const $ = UI.$;
  const moeda = Formato.moeda;

  let produto = null;
  let codigo = "";        // código do registro: dois toques gravam um só
  let destino = "";       // "guardado" | "venda" | "pessoal" | "falha"
  let parte = 0.5;        // até onde a falha foi
  let pedido = null;      // {pedidoId, itemId, detalhe, pecas, para} quando é para um pedido

  /** @param {object} [para] o pedido de onde veio o toque */
  function abrir(p, para) {
    produto = p;
    pedido = para || null;
    codigo = Storage.uid("reg");
    parte = 0.5;
    $("tituloImprimi").textContent = p.nome;
    $("impPedido").hidden = !pedido;
    $("impPedido").textContent = pedido ? `Para o pedido de ${pedido.para}${pedido.detalhe ? ` · ${pedido.detalhe}` : ""}` : "";
    // No pedido a venda acontece na entrega: aqui a peça só fica pronta ou falha.
    $("impDestino").querySelectorAll(".chip").forEach((c) => {
      c.hidden = Boolean(pedido) && !["guardado", "falha"].includes(c.dataset.destino);
      if (c.dataset.destino === "guardado") c.textContent = pedido ? "Ficou pronta" : "Pronta, ainda não vendi";
    });
    $("impPecas").value = pedido ? pedido.pecas : 1;
    $("impPreco").value = p.precoPadrao || (p.precoSugerido ? p.precoSugerido.toFixed(2) : "");
    $("impCliente").value = "";
    $("impPago").checked = false;
    $("impMotivo").value = "";

    const receita = Impressoes.receita(p, Storage.getRegistros());
    $("impFilamentos").innerHTML = "";
    if (!receita.length) linha("", "");
    receita.forEach((f) => linha(f.roloId, f.pesoUnitG));
    $("impOrigem").textContent = !receita.length ? "Ainda não sei quanto esta peça gasta. Digite as gramas: na próxima vez elas já vêm."
      : receita.some((f) => !f.roloId) ? "Escolha o rolo que você usou."
      : "";
    escolherDestino(pedido || p.categoria === "venda" ? "guardado" : "pessoal");
    $("dlgImprimi").showModal();
  }

  // --------------------------------------------------------------- Linhas
  // Cada linha lembra as gramas de UMA peça inteira (data-peca). Mudar a
  // quantidade ou até onde a falha foi refaz o total a partir daí.

  function linha(roloId, porPeca) {
    const div = document.createElement("div");
    div.className = "imp-filamento";
    div.dataset.peca = porPeca;
    div.dataset.rolo = roloId;
    div.innerHTML = `
      <select class="imp-rolo" aria-label="Rolo usado"><option value="">Escolha o rolo…</option>${UI.Rolos.opcoesHtml(roloId)}</select>
      <div class="input-unidade"><input type="number" class="imp-gramas" min="0" step="0.01" inputmode="decimal" aria-label="Gramas que saíram deste rolo" /><span aria-hidden="true">g</span></div>
      <button type="button" class="btn btn-icon btn-ghost imp-remover" title="Tirar este rolo" aria-label="Tirar este rolo">${UI.icone("fechar")}</button>
      <small class="imp-sobra"></small>`;
    $("impFilamentos").appendChild(div);
  }

  const linhas = () => [...$("impFilamentos").children];
  const pecas = () => Math.max(1, Math.round(Contas.num($("impPecas").value)));
  const fator = () => pecas() * (destino === "falha" ? parte : 1);

  /** Refaz as gramas e, onde a pessoa não escolheu o rolo, a sugestão. */
  function refazer() {
    linhas().forEach((d) => {
      if (d.dataset.peca !== "") d.querySelector(".imp-gramas").value = Math.round(Contas.num(d.dataset.peca) * fator() * 100) / 100;
      if (d.dataset.rolo && !d.dataset.escolhido) {
        d.querySelector(".imp-rolo").value = Filamentos.escolherRolo(d.dataset.rolo, Contas.num(d.querySelector(".imp-gramas").value), UI.Rolos.lista(), UI.Rolos.estado);
      }
    });
    conferir();
  }

  // -------------------------------------------------------------- Escolhas

  function marcar(chips, atributo, valor) {
    chips.querySelectorAll(".chip").forEach((c) => {
      const este = c.dataset[atributo] === String(valor);
      c.classList.toggle("is-active", este);
      c.setAttribute("aria-pressed", este);
    });
  }

  function escolherDestino(qual) {
    destino = qual;
    const falhou = qual === "falha";
    marcar($("impDestino"), "destino", qual);
    marcar($("impParte"), "parte", parte);
    $("impCamposVenda").hidden = qual !== "venda";
    $("impCamposFalha").hidden = !falhou;
    $("impPecasRotulo").textContent = falhou ? "Quantas peças estavam na mesa" : "Quantas peças saíram";
    $("btnImprimiSalvar").textContent = falhou ? "Registrar a falha" : "Baixar do estoque";
    refazer();
  }

  function ler() {
    return {
      produto, data: UI.isoLocal(new Date()), destino, pecas: pecas(), parte,
      linhas: linhas().map((d) => ({ roloId: d.querySelector(".imp-rolo").value, gramas: Contas.num(d.querySelector(".imp-gramas").value) })),
      custoUnit: UI.Produtos.custoMedio(produto), precoUnit: $("impPreco").value,
      cliente: $("impCliente").value.trim(), pago: $("impPago").checked, motivo: $("impMotivo").value,
      ...(pedido ? { pedidoId: pedido.pedidoId, itemId: pedido.itemId, detalhe: pedido.detalhe } : {}),
    };
  }

  /** Mostra quanto sobra em cada rolo e o que vai ser gravado. */
  function conferir() {
    const o = ler();
    // O mesmo rolo pode estar em duas linhas: a sobra desconta as duas.
    const gasto = new Map();
    o.linhas.forEach((l) => gasto.set(l.roloId, (gasto.get(l.roloId) || 0) + l.gramas));
    linhas().forEach((d, i) => {
      const r = UI.Rolos.rolo(o.linhas[i].roloId);
      const sobra = r ? UI.Rolos.estado(r).saldo - gasto.get(r.id) : 0;
      const trocou = r && d.dataset.rolo && !d.dataset.escolhido && r.id !== d.dataset.rolo;
      const alvo = d.querySelector(".imp-sobra");
      alvo.classList.toggle("aviso", Boolean(r) && (sobra < 0 || Boolean(trocou)));
      alvo.textContent = !r ? "" : sobra < 0 ? `Faltam ${Formato.gramas(-sobra)} neste rolo. Se trocou no meio, adicione o outro.`
        : `${trocou ? "O de sempre não dá. " : ""}Sobram ${Formato.gramas(sobra)}`;
      d.querySelector(".imp-remover").hidden = linhas().length < 2;
    });
    const usadas = o.linhas.filter((l) => l.gramas > 0);
    const semRolo = usadas.some((l) => !l.roloId);
    $("btnImprimiSalvar").disabled = !usadas.length || semRolo;
    const t = Impressoes.totaisDoRegistro(Impressoes.montar(o, UI.Rolos.lista()), UI.Rolos.lista());
    $("previaImprimi").textContent = !usadas.length ? "Digite as gramas para continuar."
      : semRolo ? "Escolha o rolo de cada linha."
      : `${Formato.gramas(t.pesoTotalG)} de filamento · custo ${moeda(t.custoTotal)}` +
        (destino === "venda" ? ` · venda ${moeda(t.valorTotal)} · lucro ${moeda(t.lucro)}` : "");
  }

  // --------------------------------------------------------------- Gravar

  function salvar(e) {
    e.preventDefault();
    if ($("btnImprimiSalvar").disabled) return;
    const id = codigo;
    const o = ler();
    if (destino === "venda") o.clienteId = UI.Clientes.codigoDe(o.cliente);
    if (!Storage.salvarItem("registros", id, Impressoes.montar(o, UI.Rolos.lista()))) {
      UI.flash("Este navegador não conseguiu guardar. Libere espaço e tente de novo.");
      return;
    }
    $("dlgImprimi").close();
    UI.recarregarDados(["registros"]);
    UI.flash(destino === "falha" ? "Falha registrada. O filamento saiu do rolo." : "Registrado. O filamento saiu do rolo.",
      "Desfazer", () => UI.Vendas.desfazer(id));
  }

  function bind() {
    $("formImprimi").addEventListener("submit", salvar);
    $("impDestino").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (c) escolherDestino(c.dataset.destino);
    });
    $("impParte").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (c) { parte = Number(c.dataset.parte); marcar($("impParte"), "parte", parte); refazer(); }
    });
    $("impPecas").addEventListener("input", refazer);
    ["impPreco", "impCliente"].forEach((id) => $(id).addEventListener("input", conferir));
    $("btnImpOutroRolo").addEventListener("click", () => { linha("", ""); conferir(); });
    $("impFilamentos").addEventListener("input", (e) => {
      const d = e.target.closest(".imp-filamento");
      if (e.target.matches(".imp-rolo")) d.dataset.escolhido = "sim";
      if (e.target.matches(".imp-gramas")) d.dataset.peca = e.target.value === "" ? "" : Contas.num(e.target.value) / fator();
      conferir();
    });
    $("impFilamentos").addEventListener("click", (e) => {
      if (!e.target.closest(".imp-remover") || linhas().length < 2) return;
      e.target.closest(".imp-filamento").remove();
      conferir();
    });
  }

  return { bind, abrir };
})();
