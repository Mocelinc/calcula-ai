/* =========================================================================
   Calcula.AI — impressoes/vender.js
   O botão "Vendi" de um lote de peças prontas: vende todas ou só uma parte.
   O lote não muda e o filamento não sai de novo do rolo. Entra uma venda que
   aponta para o lote, e o que resta nele passa a ser a diferença.
   Público: UI.Vender.{ bind, abrir }
   ========================================================================= */

UI.Vender = (() => {
  const $ = UI.$;
  const moeda = Formato.moeda;

  let lote = null;
  let resta = 0;
  let codigo = "";          // código da venda: dois toques gravam uma só
  let pagamento = "pago";   // "pago" | "parcial" | "pendente"

  function abrir(id) {
    lote = Storage.getRegistros().find((r) => r.id === id);
    if (!lote) return;
    resta = Impressoes.restaNoLote(lote, Impressoes.saidasDosLotes(Storage.getRegistros()));
    if (resta < 1) { UI.flash("Este lote já foi todo vendido."); return; }
    codigo = Storage.uid("reg");
    const p = UI.Produtos.produto(lote.produtoId);
    $("tituloVender").textContent = `Vendi ${p ? p.nome : lote.produtoNome || "a peça"}`;
    // Peça feita para um pedido em aberto deve sair pela entrega do pedido.
    const e = lote.pedidoId && UI.Pedidos.estados().get(lote.pedidoId);
    $("venderAviso").hidden = !(e && Pedidos.emAberto(e));
    $("venderAviso").textContent = e ? `Estas peças foram feitas para o pedido de ${e.pedido.cliente || "alguém sem nome"}. Se vender aqui, elas voltam a faltar lá.` : "";
    $("venderQtd").value = 1;
    $("venderQtd").max = resta;
    $("venderPreco").value = p ? p.precoPadrao || (p.precoSugerido ? p.precoSugerido.toFixed(2) : "") : "";
    $("venderCliente").value = "";
    $("venderRecebido").value = "";
    escolherPagamento("pago");
    $("dlgVender").showModal();
  }

  function escolherPagamento(qual) {
    pagamento = qual;
    $("venderPagamento").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("is-active", c.dataset.pagamento === qual);
      c.setAttribute("aria-pressed", c.dataset.pagamento === qual);
    });
    $("venderCampoRecebido").hidden = qual !== "parcial";
    conferir();
  }

  function ler() {
    return {
      data: UI.isoLocal(new Date()), qtd: Math.round(Contas.num($("venderQtd").value)), precoUnit: Contas.num($("venderPreco").value),
      cliente: $("venderCliente").value.trim(), statusPagamento: pagamento, valorRecebido: Contas.num($("venderRecebido").value),
    };
  }

  function conferir() {
    const o = ler();
    const serve = o.qtd >= 1 && o.qtd <= resta;
    $("btnVenderSalvar").disabled = !serve;
    const t = Impressoes.totaisDoRegistro(Impressoes.vendaDoLote(lote, o, UI.Rolos.lista()), UI.Rolos.lista());
    const sobra = resta - o.qtd;
    $("previaVender").textContent = !serve ? `Há ${Formato.plural(resta, "peça")} neste lote.`
      : `Venda de ${moeda(t.valorTotal)} · lucro ${moeda(t.lucro)} · ` +
        (sobra ? `${sobra === 1 ? "fica 1 peça" : `ficam ${sobra} peças`} para vender` : "o lote fica todo vendido");
  }

  function salvar(e) {
    e.preventDefault();
    if ($("btnVenderSalvar").disabled) return;
    const id = codigo;
    const o = ler();
    const dados = Impressoes.vendaDoLote(lote, { ...o, clienteId: UI.Clientes.codigoDe(o.cliente) }, UI.Rolos.lista());
    if (!Storage.salvarItem("registros", id, dados)) {
      UI.flash("Este navegador não conseguiu guardar. Libere espaço e tente de novo.");
      return;
    }
    $("dlgVender").close();
    UI.recarregarDados(["registros"]);
    UI.flash("Venda registrada.", "Desfazer", () => UI.Vendas.desfazer(id));
  }

  function bind() {
    $("formVender").addEventListener("submit", salvar);
    $("formVender").addEventListener("input", conferir);
    $("btnVenderTudo").addEventListener("click", () => { $("venderQtd").value = resta; conferir(); });
    $("venderPagamento").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (c) escolherPagamento(c.dataset.pagamento);
    });
  }

  return { bind, abrir };
})();
