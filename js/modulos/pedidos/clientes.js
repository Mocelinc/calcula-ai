/* =========================================================================
   Calcula.AI — pedidos/clientes.js
   Os clientes: quem são, o contato, o que já compraram e quanto devem.
   Ninguém precisa cadastrar: o nome escrito num pedido ou numa venda vira
   cliente, e nome já conhecido cai no mesmo.
   Público: UI.Clientes.{ bind, abrir, codigoDe, preencherSugestoes, cartoesHtml }
   ========================================================================= */

UI.Clientes = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const moeda = Formato.moeda;

  let editando = null;

  /** Código do cliente com este nome; se ainda não existe, cadastra. */
  function codigoDe(nome) {
    if (!nome) return undefined;
    const clientes = Storage.getClientes();
    const ja = Pedidos.acharCliente(nome, clientes);
    if (ja && ja.arquivadoEm) Storage.salvarItem("clientes", ja.id, { arquivadoEm: undefined });   // voltou a comprar
    if (ja) return ja.id;
    const id = Pedidos.codigoDoCliente(nome, clientes) || Storage.uid("cli");
    Storage.salvarItem("clientes", id, { nome });
    return id;
  }

  /** Os nomes aparecem enquanto a pessoa digita, em qualquer campo de cliente. */
  function preencherSugestoes() {
    $("listaClientes").innerHTML = Storage.getClientes().filter((c) => !c.arquivadoEm)
      .map((c) => c.nome).sort((a, b) => a.localeCompare(b, "pt-BR")).map((n) => `<option value="${escapeHtml(n)}"></option>`).join("");
  }

  /** O que o cliente já comprou e o que ainda deve. */
  function resumo(cliente, estados) {
    const rolos = UI.Rolos.lista();
    const vendas = UI.Pedidos.registros().filter((r) => r.tipo === "venda" && Impressoes.vale(r) && Pedidos.ehDoCliente(r, cliente));
    const pedidos = [...estados.values()].filter((e) => Pedidos.ehDoCliente(e.pedido, cliente));
    const valor = (r) => Impressoes.totaisDoRegistro(r, rolos).valorTotal;
    const avulsas = vendas.filter((r) => !r.pedidoId);
    return {
      vendas, pedidos,
      comprou: vendas.reduce((s, r) => s + valor(r), 0),
      lucro: vendas.reduce((s, r) => s + Impressoes.totaisDoRegistro(r, rolos).lucro, 0),
      deve: pedidos.filter((e) => e.pedido.situacao === "aprovado").reduce((s, e) => s + e.receber, 0) +
        avulsas.reduce((s, r) => s + valor(r) - Impressoes.recebidoDe(r, valor(r)), 0),
    };
  }

  function cartoesHtml(estados) {
    return Storage.getClientes().filter((c) => !c.arquivadoEm).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")).map((c) => {
      const r = resumo(c, estados);
      const abertos = r.pedidos.filter(Pedidos.emAberto).length;
      return `
      <article class="item-card" data-cliente="${c.id}">
        <header class="item-card-topo">
          <div><h3>${escapeHtml(c.nome)}</h3>${c.contato ? `<span class="sub">${escapeHtml(c.contato)}</span>` : ""}</div>
          <button type="button" class="btn btn-secondary btn-sm cli-abrir">Abrir</button>
        </header>
        <p class="item-card-detalhe">${[
          r.comprou ? `Comprou ${moeda(r.comprou)}` : "Ainda não comprou",
          abertos ? Formato.plural(abertos, "pedido") + " em aberto" : "",
          r.deve > 0.005 ? `falta pagar ${moeda(r.deve)}` : "",
        ].filter(Boolean).join(" · ")}</p>
      </article>`;
    }).join("");
  }

  // ------------------------------------------------------------------ Janela

  function abrir(id) {
    editando = Storage.getClientes().find((c) => c.id === id);
    if (!editando) return;
    $("tituloCliente").textContent = editando.nome;
    $("cliNome").value = editando.nome;
    $("cliContato").value = editando.contato || "";
    $("cliObs").value = editando.obs || "";
    const r = resumo(editando, UI.Pedidos.estados());
    const linhas = [
      ...r.pedidos.map((e) => ({ data: (e.pedido.criadoEm || "").slice(0, 10), nome: (e.pedido.itens || []).map((i) => `${i.qtd}x ${i.nome}`).join(", "), sobre: `pedido · ${Pedidos.ROTULO[e.situacao].toLowerCase()}`, valor: e.total })),
      ...r.vendas.filter((v) => !v.pedidoId).map((v) => {
        const p = UI.Produtos.produto(v.produtoId);
        return { data: v.data, nome: `${v.qtd}x ${p ? p.nome : v.produtoNome || "Venda"}`, sobre: "venda avulsa", valor: Impressoes.totaisDoRegistro(v, UI.Rolos.lista()).valorTotal };
      }),
    ].sort((a, b) => (a.data < b.data ? 1 : -1));
    $("cliConta").textContent = `Comprou ${moeda(r.comprou)}${r.comprou ? ` · lucro ${moeda(r.lucro)}` : ""}${r.deve > 0.005 ? ` · falta pagar ${moeda(r.deve)}` : ""}`;
    $("cliHistorico").innerHTML = linhas.map((l) => `
      <li><span>${escapeHtml(l.nome)}<small>${Formato.diaMesAno(l.data)} · ${l.sobre}</small></span><span class="num">${moeda(l.valor)}</span></li>`).join("");
    $("cliHistorico").hidden = !linhas.length;
    $("dlgCliente").showModal();
  }

  function salvar(e) {
    e.preventDefault();
    const nome = $("cliNome").value.trim();
    const outro = Pedidos.acharCliente(nome, Storage.getClientes().filter((c) => c.id !== editando.id));
    if (outro) { UI.flash(`Já existe um cliente chamado ${outro.nome}.`); return; }
    const ok = [Storage.salvarItem("clientes", editando.id, { nome, contato: $("cliContato").value.trim(), obs: $("cliObs").value.trim() }, editando)];
    // O nome também fica escrito nos pedidos e nas vendas. Eles acompanham a troca.
    if (nome !== editando.nome) {
      const dele = (x) => Pedidos.ehDoCliente(x, editando);
      Storage.getPedidos().filter(dele).forEach((p) => ok.push(Storage.salvarItem("pedidos", p.id, { cliente: nome, clienteId: editando.id })));
      Storage.getRegistros().filter((r) => r.tipo === "venda" && dele(r)).forEach((r) => ok.push(Storage.salvarItem("registros", r.id, { cliente: nome, clienteId: editando.id })));
    }
    if (ok.includes(false)) { UI.flash("Este navegador não conseguiu guardar. Libere espaço e tente de novo."); return; }
    $("dlgCliente").close();
    UI.recarregarDados(["clientes"]);
    UI.flash("Cliente salvo.");
  }

  function arquivar() {
    const c = editando;
    Storage.salvarItem("clientes", c.id, { arquivadoEm: UI.isoLocal(new Date()) });
    $("dlgCliente").close();
    UI.recarregarDados(["clientes"]);
    UI.flash(`${c.nome} saiu da lista. As compras continuam guardadas.`, "Desfazer", () => {
      Storage.salvarItem("clientes", c.id, { arquivadoEm: undefined });
      UI.recarregarDados(["clientes"]);
    });
  }

  function bind() {
    $("formCliente").addEventListener("submit", salvar);
    $("btnArquivarCliente").addEventListener("click", arquivar);
  }

  return { bind, abrir, codigoDe, preencherSugestoes, cartoesHtml };
})();
