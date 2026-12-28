/* =========================================================================
   Calcula.AI — pedidos/tela.js
   Tela Pedidos: os pedidos por situação, a fila de impressão, o que falta
   receber e os clientes. Também é aqui que as outras telas perguntam como
   está um pedido. As janelas moram em ficha.js e clientes.js.
   Público: UI.Pedidos.{ bind, atualizar, mostrar, estados, registros, linhasDaFila, filamento,
                         linhaDaFilaHtml, imprimirDaFila, avulsasAReceber, avulsaHtml, faltaReceber,
                         seloHtml, prazoTexto, pecasTexto }
   ========================================================================= */

UI.Pedidos = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const moeda = Formato.moeda;

  let vista = "abertos";   // "abertos" | "orcamentos" | "fila" | "receber" | "entregues" | "cancelados" | "clientes"

  // -------------------------------------------- Consultas dos outros módulos

  /** Como está cada pedido agora. @returns {Map} de Pedidos.situacoes */
  function estados() { return Pedidos.situacoes(Storage.getPedidos(), Storage.getRegistros(), Storage.getPagamentos()); }

  /** Os registros com o pagamento dos pedidos já aplicado: é o que as contas de dinheiro usam. */
  function registros() { return Pedidos.comPagamentos(Storage.getRegistros(), Storage.getPagamentos()); }

  function linhasDaFila(e = estados()) {
    return Pedidos.fila(e, { produtos: Storage.getProdutos(), registros: Storage.getRegistros(), rolos: Storage.getRolos() });
  }

  function filamento(linhas) {
    return Pedidos.filamentoDaFila(linhas, UI.Rolos.lista(), (r) => UI.Rolos.estado(r).restante);
  }

  /** Vendas fora de pedido que ainda não foram pagas por inteiro, da mais antiga para a mais nova. */
  function avulsasAReceber() {
    return Storage.getRegistros()
      .filter((r) => r.tipo === "venda" && !r.pedidoId && Impressoes.vale(r) && r.statusPagamento !== "pago")
      .map((reg) => {
        const valor = Impressoes.totaisDoRegistro(reg, UI.Rolos.lista()).valorTotal;
        return { reg, valor, falta: valor - Impressoes.recebidoDe(reg, valor) };
      })
      .filter((x) => x.falta > 0.005)
      .sort((a, b) => (a.reg.data < b.reg.data ? -1 : 1));
  }

  /** Tudo que falta receber: pedidos aprovados e vendas avulsas. */
  function faltaReceber(e = estados()) {
    return [...e.values()].filter((x) => x.pedido.situacao === "aprovado").reduce((s, x) => s + x.receber, 0) +
      avulsasAReceber().reduce((s, x) => s + x.falta, 0);
  }

  // -------------------------------------------------------------- Pedacinhos

  const SELO = { orcamento: "", aprovado: "selo-pessoal", imprimindo: "selo-baixo", pronto: "selo-ok", entregue: "selo-ok", cancelado: "" };
  const seloHtml = (e) => `<span class="selo ${SELO[e.situacao]}">${Pedidos.ROTULO[e.situacao]}</span>`;

  /** "entrega 10/01, faltam 3 dias". Pedido encerrado não conta mais os dias. */
  function prazoTexto(pedido, encerrado) {
    if (encerrado) return pedido.prazo ? `prazo ${Formato.diaMes(pedido.prazo)}` : "";
    const dias = Pedidos.diasAte(pedido.prazo, UI.isoLocal(new Date()));
    if (dias === null) return "sem prazo";
    const quando = dias < 0 ? `atrasado ${Formato.plural(-dias, "dia")}` : dias === 0 ? "é hoje" : dias === 1 ? "é amanhã" : `faltam ${dias} dias`;
    return `entrega ${Formato.diaMes(pedido.prazo)}, ${quando}`;
  }

  function pagamentoTexto(e) {
    if (e.situacao === "cancelado") return e.recebido ? `Cancelado com ${moeda(e.recebido)} já recebidos` : moeda(e.total);
    if (e.situacao === "orcamento") return moeda(e.total) + (e.recebido ? ` · já recebeu ${moeda(e.recebido)}` : "");
    if (e.aMais) return `${moeda(e.total)} · recebeu ${moeda(e.aMais)} a mais, confira`;
    return `${moeda(e.total)} · ${e.receber ? `falta receber ${moeda(e.receber)}` : "tudo pago"}`;
  }

  function pecasTexto(e) {
    const s = (campo) => e.itens.reduce((n, i) => n + i[campo], 0);
    const partes = [];
    if (s("falta")) partes.push(`falta imprimir ${Formato.plural(s("falta"), "peça")}`);
    if (s("prontas")) partes.push(`${Formato.plural(s("prontas"), "pronta")}${s("doEstoque") ? ` (${s("doEstoque")} do estoque)` : ""}`);
    if (s("entregues") && e.situacao !== "entregue") partes.push(Formato.plural(s("entregues"), "entregue"));
    return partes.join(" · ");
  }

  function cartao(e) {
    const p = e.pedido;
    const atrasado = Pedidos.emAberto(e) && p.prazo && p.prazo < UI.isoLocal(new Date());
    const principal = e.situacao === "orcamento" ? '<button type="button" class="btn btn-primary btn-sm ped-aprovar">Aprovou</button>'
      : e.situacao === "pronto" ? '<button type="button" class="btn btn-primary btn-sm ped-entregar">Entregar</button>'
      : e.situacao === "entregue" && e.receber ? '<button type="button" class="btn btn-primary btn-sm ped-receber">Recebi</button>' : "";
    return `
      <article class="item-card" data-pedido="${p.id}">
        <header class="item-card-topo">
          <div>
            <h3>${escapeHtml(p.cliente || "Sem nome")}</h3>
            <span class="sub ${atrasado ? "ped-atraso" : ""}">${prazoTexto(p, ["entregue", "cancelado"].includes(e.situacao))}</span>
          </div>
          ${seloHtml(e)}
        </header>
        <p class="ped-itens">${(p.itens || []).map((i) => `${i.qtd}x ${escapeHtml(i.nome)}${i.detalhe ? ` <small>${escapeHtml(i.detalhe)}</small>` : ""}`).join("<br>")}</p>
        <p class="item-card-detalhe">${[Pedidos.emAberto(e) ? pecasTexto(e) : "", pagamentoTexto(e)].filter(Boolean).join("<br>")}</p>
        <div class="calc-acoes">${principal}<button type="button" class="btn btn-secondary btn-sm ped-abrir">Abrir</button></div>
      </article>`;
  }

  /** Venda sem pedido, ainda não paga. */
  function avulsaHtml({ reg, valor, falta }) {
    const prod = UI.Produtos.produto(reg.produtoId);
    return { nome: escapeHtml(prod ? prod.nome : reg.produtoNome || "Venda"),
             sobre: `${escapeHtml(reg.cliente || "sem nome")} · ${Formato.diaMes(reg.data)}${falta < valor ? ` · de ${moeda(valor)}` : ""}`,
             falta: moeda(falta) };
  }

  function cartaoAvulsa(x) {
    const t = avulsaHtml(x);
    return `
      <article class="item-card" data-venda="${x.reg.id}">
        <header class="item-card-topo">
          <div><h3>${t.nome}</h3><span class="sub">${t.sobre}</span></div>
          <span class="selo">venda avulsa</span>
        </header>
        <p class="item-card-detalhe">Falta receber ${t.falta}</p>
        <div class="calc-acoes">
          <button type="button" class="btn btn-primary btn-sm venda-recebi">Recebi</button>
          <button type="button" class="btn btn-secondary btn-sm venda-abrir">Abrir</button>
        </div>
      </article>`;
  }

  // -------------------------------------------------------------------- Fila

  /** De qual rolo sairia, com o aviso quando ele não dá conta. */
  function roloTexto(l) {
    if (!l.filamentos.length) return "não sei quanto gasta";
    return [...new Set(l.filamentos.map((f) => {
      const id = Filamentos.escolherRolo(f.roloId, f.gramas, UI.Rolos.lista(), UI.Rolos.estado);
      const r = UI.Rolos.rolo(id);
      if (!r) return `${Formato.gramas(f.gramas)} de filamento a escolher`;
      return `${Formato.gramas(f.gramas)} do ${Filamentos.codigoDe(r) || r.nome}${UI.Rolos.estado(r).saldo < f.gramas ? " (não dá)" : ""}`;
    }))].join(" + ");
  }

  /** Uma linha da fila. Na tela Hoje ela aparece sem as setas. */
  function linhaDaFilaHtml(l, i, comSetas, total) {
    return `
      <li data-i="${i}">
        <span class="fila-pos">${i + 1}</span>
        <div class="fila-texto">
          <strong>${l.falta}x ${escapeHtml(l.item.nome)}</strong>${l.item.detalhe ? ` <small class="na-linha">${escapeHtml(l.item.detalhe)}</small>` : ""}
          <small>${escapeHtml(l.pedido.cliente || "Sem nome")} · ${prazoTexto(l.pedido)}</small>
          <small>${[l.minutos ? Formato.tempo(l.minutos / 60) : "", escapeHtml(roloTexto(l))].filter(Boolean).join(" · ")}</small>
        </div>
        <div class="fila-botoes">
          ${comSetas ? `
          <button type="button" class="btn btn-icon btn-ghost fila-sobe" title="Imprimir antes" aria-label="Subir na fila"${i === 0 ? " disabled" : ""}>${UI.icone("sobe")}</button>
          <button type="button" class="btn btn-icon btn-ghost fila-desce" title="Imprimir depois" aria-label="Descer na fila"${i === total - 1 ? " disabled" : ""}>${UI.icone("desce")}</button>` : ""}
          <button type="button" class="btn btn-secondary btn-sm fila-imprimi">Imprimi</button>
        </div>
      </li>`;
  }

  function filaHtml(linhas) {
    const f = filamento(linhas);
    const curtos = f.tipos.filter((t) => t.falta > 0);
    const minutos = linhas.reduce((s, l) => s + l.minutos, 0);
    const semTempo = linhas.filter((l) => !l.minutos).length;
    const avisos = [
      ...curtos.map((t) => `${t.nome}: a fila precisa de ${Formato.gramasInteiras(t.precisa)} e há ${Formato.gramasInteiras(t.tem)}. Faltam ${Formato.gramasInteiras(t.falta)}.`),
      ...(f.semGramas ? [`${Formato.plural(f.semGramas, "item")} fora desta conta: falta saber as gramas ou o rolo.`.replace("items", "itens")] : []),
    ];
    return `
      <p class="fila-resumo">${curtos.length || !f.tipos.length ? "" : "O filamento em estoque dá para a fila. "}${minutos ? `Tempo: ${Formato.tempo(minutos / 60)}${semTempo ? `, sem contar ${semTempo} que ainda não têm tempo` : ""}.` : ""}</p>
      ${avisos.map((a) => `<p class="calc-mudanca">${escapeHtml(a)}</p>`).join("")}
      <ol class="fila">${linhas.map((l, i) => linhaDaFilaHtml(l, i, true, linhas.length)).join("")}</ol>
      ${linhas.some((l) => l.mao !== undefined) ? '<button type="button" class="btn btn-ghost btn-sm" id="btnFilaSugerida">Voltar à ordem sugerida</button>' : ""}`;
  }

  function imprimirDaFila(l) {
    UI.Pedido.imprimir(l.pedido.id, l.item.id);
  }

  function mover(de, para) {
    const mudou = Pedidos.moverNaFila(linhasDaFila(), de, para);
    const ok = Object.entries(mudou).every(([id, fila]) => Storage.salvarItem("pedidos", id, { fila }));
    if (!ok) UI.flash("Este navegador não conseguiu guardar. Libere espaço e tente de novo.");
    UI.recarregarDados(["pedidos"]);
  }

  function ordemSugerida() {
    Storage.getPedidos().filter((p) => p.fila).forEach((p) => Storage.salvarItem("pedidos", p.id, { fila: undefined }));
    UI.recarregarDados(["pedidos"]);
    UI.flash("A fila voltou para a ordem do prazo.");
  }

  // ----------------------------------------------------------------- Desenho

  const VISTAS = {
    abertos: { quais: Pedidos.emAberto, vazio: "Nenhum pedido em aberto. Um orçamento aprovado aparece aqui." },
    orcamentos: { quais: (e) => e.situacao === "orcamento", vazio: "Nenhum orçamento esperando resposta." },
    receber: { quais: (e) => e.pedido.situacao === "aprovado" && e.receber > 0, vazio: "Nada a receber. Tudo pago." },
    entregues: { quais: (e) => e.situacao === "entregue", vazio: "Nenhum pedido entregue ainda." },
    cancelados: { quais: (e) => e.situacao === "cancelado", vazio: "Nenhum pedido cancelado." },
  };

  function atualizar() {
    if (!$("listaPedidos")) return;
    UI.Clientes.preencherSugestoes();
    const todos = estados();
    const abertos = [...todos.values()].filter(Pedidos.emAberto);
    const linhas = linhasDaFila(todos);

    $("resumoPedidos").innerHTML = `
      <div class="resumo-item"><span>Em aberto</span><strong>${abertos.length}</strong></div>
      <div class="resumo-item"><span>Peças para imprimir</span><strong>${linhas.reduce((s, l) => s + l.falta, 0)}</strong></div>
      <div class="resumo-item ${faltaReceber(todos) > 0 ? "atencao" : ""}"><span>Falta receber</span><strong>${moeda(faltaReceber(todos))}</strong></div>`;

    $("vistaPedidos").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("is-active", c.dataset.vista === vista);
      c.setAttribute("aria-pressed", c.dataset.vista === vista);
    });
    const alvo = $("listaPedidos");
    alvo.classList.toggle("profile-list", vista !== "fila");
    let vazio = "";
    if (vista === "fila") {
      alvo.innerHTML = linhas.length ? filaHtml(linhas) : "";
      vazio = linhas.length ? "" : "Nada na fila. O que falta imprimir dos pedidos aprovados aparece aqui.";
    } else if (vista === "clientes") {
      alvo.innerHTML = UI.Clientes.cartoesHtml(todos);
      vazio = alvo.innerHTML ? "" : "Nenhum cliente ainda. O nome que você escrever num pedido ou numa venda entra aqui.";
    } else {
      const v = VISTAS[vista];
      const lista = [...todos.values()].filter(v.quais);    // já vem por prazo
      if (vista === "entregues" || vista === "cancelados") lista.reverse();
      const avulsas = vista === "receber" ? avulsasAReceber() : [];
      alvo.innerHTML = lista.map(cartao).join("") + avulsas.map(cartaoAvulsa).join("");
      vazio = lista.length + avulsas.length ? "" : v.vazio;
    }
    $("vazioPedidos").hidden = !vazio;
    $("vazioPedidos").textContent = vazio;
  }

  function mostrar(qual) { vista = qual; UI.showView("pedidos"); }

  // ----------------------------------------------------------------- Eventos

  function bind() {
    $("btnNovoPedido").addEventListener("click", () => UI.Pedido.editar(null));
    $("btnCalcularPeca").addEventListener("click", () => UI.showView("calc"));
    $("vistaPedidos").addEventListener("click", (e) => {
      const c = e.target.closest(".chip");
      if (c) { vista = c.dataset.vista; atualizar(); }
    });
    $("listaPedidos").addEventListener("click", (e) => {
      const alvo = (sel) => e.target.closest(sel);
      const pedido = alvo("[data-pedido]"), venda = alvo("[data-venda]"), linha = alvo(".fila li"), cliente = alvo("[data-cliente]");
      if (pedido) {
        const id = pedido.dataset.pedido;
        if (alvo(".ped-abrir")) UI.Pedido.abrir(id);
        if (alvo(".ped-aprovar")) UI.Pedido.aprovar(id);
        if (alvo(".ped-entregar")) UI.Pedido.entregar(id);
        if (alvo(".ped-receber")) UI.Pedido.receber(id);
      }
      if (venda) {
        if (alvo(".venda-recebi")) UI.Vendas.recebi(venda.dataset.venda);
        if (alvo(".venda-abrir")) UI.Vendas.abrir(venda.dataset.venda);
      }
      if (linha) {
        const i = Number(linha.dataset.i);
        if (alvo(".fila-sobe")) mover(i, i - 1);
        if (alvo(".fila-desce")) mover(i, i + 1);
        if (alvo(".fila-imprimi")) imprimirDaFila(linhasDaFila()[i]);
      }
      if (cliente && alvo(".cli-abrir")) UI.Clientes.abrir(cliente.dataset.cliente);
      if (alvo("#btnFilaSugerida")) ordemSugerida();
    });
  }

  return { bind, atualizar, mostrar, estados, registros, linhasDaFila, filamento, linhaDaFilaHtml, imprimirDaFila,
           avulsasAReceber, avulsaHtml, faltaReceber, seloHtml, prazoTexto, pecasTexto };
})();
