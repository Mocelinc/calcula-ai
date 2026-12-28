/* =========================================================================
   Calcula.AI — filamentos/ficha.js
   A janela de um rolo: saldo, extrato e o que dá para fazer com ele (pesar,
   comprar mais um, dar como acabado, imprimir a etiqueta).
   O QR da etiqueta abre o app em #rolo=CODIGO, direto nesta janela.
   O saldo nunca é digitado: pesar e "acabou" gravam um acerto, que também
   pode ser desfeito.
   Público: UI.Ficha.{ bind, abrir, acabou, comprar, lancarDespesa }
   ========================================================================= */

UI.Ficha = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;

  let aberto = null;      // código do rolo na janela
  let modelos = [];       // tipos oferecidos em "Comprei filamento"

  const rolo = () => UI.Rolos.rolo(aberto);
  const sinal = (g) => `${g > 0 ? "+" : g < 0 ? "−" : ""}${Formato.gramas(Math.abs(g))}`;

  /** Grava e redesenha. Se o navegador recusar, avisa em vez de dizer que salvou. */
  function gravou(...respostas) {
    if (respostas.includes(false)) {
      UI.flash("Este navegador não conseguiu guardar. Libere espaço e tente de novo.");
      return false;
    }
    UI.recarregarDados(["rolos"]);
    if ($("dlgFicha").open && rolo()) desenhar();
    return true;
  }

  function acerto(roloId, gramas, motivo, extras = {}) {
    const id = Storage.uid("mov");
    const ok = Storage.salvarItem("movimentos", id, {
      roloId, gramas: Math.round(gramas * 100) / 100, motivo, data: UI.isoLocal(new Date()), ...extras });
    return { id, ok };
  }

  // ---------------------------------------------------------------- Janela

  const ROTULO = { compra: "Compra", impressao: "Impressão", falha: "Falha", balanca: "Acerto da balança", acabou: "Acabou", desfeito: "Desfeito" };

  function abrir(id) {
    if (!UI.Rolos.existe(id)) return false;
    aberto = id;
    desenhar();
    if (!$("dlgFicha").open) $("dlgFicha").showModal();
    return true;
  }

  function desenhar() {
    const r = rolo();
    const e = UI.Rolos.estado(r);
    const guardado = r.ativo === false;
    $("tituloFicha").textContent = r.nome;
    $("fichaSobre").textContent = [r.material, r.cor, r.marca, e.situacao].filter(Boolean).join(" · ");
    $("fichaSaldo").textContent = Formato.gramasInteiras(e.saldo);
    $("fichaAviso").hidden = e.saldo >= 0;
    $("btnFichaPesar").hidden = guardado;
    $("btnFichaAcabou").textContent = guardado ? "Voltar a usar" : "Acabou";

    const linhas = Filamentos.extrato(r, Storage.getRegistros(), Storage.getMovimentos()).reverse();
    $("fichaExtrato").innerHTML = linhas.map((l) => {
      const nome = l.item.produtoNome || (l.item.pesoLido ? `pesou ${Formato.gramas(l.item.pesoLido)}` : "");
      const pode = l.tipo !== "compra" && l.tipo !== "desfeito" && !l.item.desfeitoEm;
      return `
      <li class="${l.item.desfeitoEm ? "riscado" : ""}">
        <span>${ROTULO[l.tipo] || "Acerto"}${nome ? ` · ${escapeHtml(nome)}` : ""}<small>${l.data ? Formato.diaMesAno(l.data) : "sem data"}</small></span>
        <span class="num">${sinal(l.gramas)}</span>
        ${pode ? `<button type="button" class="btn btn-ghost btn-sm ficha-desfazer" data-tipo="${l.tipo}" data-id="${escapeHtml(l.item.id)}">Desfazer</button>` : "<span></span>"}
      </li>`;
    }).join("");
  }

  function desfazer(tipo, id) {
    if (tipo === "impressao" || tipo === "falha") { UI.Vendas.desfazer(id); if (rolo()) desenhar(); return; }
    if (!gravou(Storage.salvarItem("movimentos", id, { desfeitoEm: UI.isoLocal(new Date()) }))) return;
    UI.flash("Acerto desfeito.");
  }

  // --------------------------------------------------------- Acabou e volta

  function acabou() {
    const r = rolo();
    if (r.ativo === false) {
      if (gravou(Storage.salvarItem("rolos", r.id, { ativo: true }))) UI.flash(`${r.nome} voltou para o estoque. Pese para acertar o saldo.`);
      return;
    }
    const saldo = UI.Rolos.estado(r).saldo;
    if (!confirm(Math.round(saldo) === 0
      ? `Dar "${r.nome}" como acabado? O histórico continua guardado.`
      : `O app ainda conta ${Formato.gramasInteiras(saldo)} em "${r.nome}". Dar como acabado e zerar? O histórico continua guardado.`)) return;
    const m = saldo ? acerto(r.id, -saldo, "acabou") : { id: null, ok: true };
    if (!gravou(m.ok, Storage.salvarItem("rolos", r.id, { ativo: false }))) return;
    $("dlgFicha").close();
    UI.flash(`${r.nome} saiu do estoque.`, "Desfazer", () => {
      if (m.id) Storage.salvarItem("movimentos", m.id, { desfeitoEm: UI.isoLocal(new Date()) });
      gravou(Storage.salvarItem("rolos", r.id, { ativo: true }));
    });
  }

  // --------------------------------------------------------------- Balança

  function abrirPesagem() {
    const r = rolo();
    const guardado = Storage.getNegocio()[Filamentos.campoDoCarretel(r)];
    $("pesarNome").textContent = r.nome;
    $("pesarTotal").value = "";
    $("pesarCarretel").value = guardado === undefined ? "" : guardado;
    $("pesarCarretelDica").textContent = guardado === undefined
      ? `Pese um carretel vazio${r.marca ? ` da ${r.marca}` : ""} uma vez. O app lembra.`
      : `Guardado${r.marca ? ` para ${r.marca}` : " para rolos sem marca"}.`;
    previaPesagem();
    $("dlgPesar").showModal();
  }

  /** @returns {{filamento, diferenca}|null} null enquanto faltar número */
  function contaPesagem() {
    const total = parseFloat($("pesarTotal").value), carretel = parseFloat($("pesarCarretel").value);
    if (!(total > 0) || !(carretel >= 0) || total < carretel) return null;
    return Filamentos.acertoPorPeso(UI.Rolos.estado(rolo()).saldo, total, carretel);
  }

  function previaPesagem() {
    const c = contaPesagem();
    const r = rolo();
    $("btnPesarSalvar").disabled = !c;
    $("previaPesar").textContent = !c
      ? (parseFloat($("pesarTotal").value) < parseFloat($("pesarCarretel").value)
        ? "O total não pode ser menor que o carretel vazio." : "Digite os dois pesos.")
      : `Tem ${Formato.gramas(c.filamento)} de filamento. O app conta ${Formato.gramas(UI.Rolos.estado(r).saldo)}. Diferença: ${sinal(c.diferenca)}.` +
        (c.filamento > Contas.num(r.pesoInicialG) ? " É mais do que veio no rolo: confira o peso do carretel." : "");
  }

  function salvarPesagem(e) {
    e.preventDefault();
    const c = contaPesagem();
    if (!c) return;
    const r = rolo();
    const total = parseFloat($("pesarTotal").value), carretel = parseFloat($("pesarCarretel").value);
    const guardou = Storage.saveNegocio({ [Filamentos.campoDoCarretel(r)]: carretel });
    // A diferença é refeita agora, com o saldo deste instante.
    const m = c.diferenca ? acerto(r.id, c.diferenca, "balanca", { pesoLido: total, carretel }) : { ok: true };
    if (!gravou(guardou, m.ok)) return;
    $("dlgPesar").close();
    $("dlgFicha").close();       // o aviso com "Desfazer" fica atrás de uma janela aberta
    UI.flash(c.diferenca ? `Saldo acertado: ${sinal(c.diferenca)}.` : "Bateu com a balança. Nada mudou.",
      m.id && "Desfazer", () => desfazer("balanca", m.id));
  }

  // ---------------------------------------------------------------- Compra

  /** @param {string} [id] rolo que serve de modelo */
  function comprar(id) {
    const rolos = UI.Rolos.lista();
    modelos = Filamentos.tipos(rolos);
    const chave = id && Filamentos.chaveDoTipo(UI.Rolos.rolo(id));
    $("compraTipo").innerHTML = modelos.map((m, i) =>
      `<option value="${i}"${Filamentos.chaveDoTipo(m) === chave ? " selected" : ""}>${escapeHtml([Filamentos.nomeDoTipo(m), m.material].filter((x, k, t) => k === 0 || !Formato.semAcento(t[0]).includes(Formato.semAcento(x))).join(" · "))}</option>`).join("") +
      '<option value="">Outro filamento, que ainda não tenho…</option>';
    $("compraQtd").value = 1;
    $("compraData").value = UI.isoLocal(new Date());
    $("compraDespesa").checked = true;
    precoDoModelo();
    $("dlgCompra").showModal();
  }

  const modelo = () => modelos[$("compraTipo").value];
  const quantos = () => Math.min(50, Math.max(1, Math.round(Contas.num($("compraQtd").value))));

  function precoDoModelo() {
    const m = modelo();
    if (!m) { $("dlgCompra").close(); UI.Rolos.novo(); return; }     // tipo novo: cadastro completo
    $("compraPreco").value = Contas.num(m.custoTotal) || "";
    previaCompra();
  }

  function previaCompra() {
    const m = modelo(), n = quantos(), preco = Contas.num($("compraPreco").value);
    const codigos = Filamentos.proximosCodigos(UI.Rolos.lista(), n);
    $("previaCompra").textContent = `Cria ${n === 1 ? codigos[0] : `${codigos[0]} a ${codigos[n - 1]}`}, com ${Formato.gramasInteiras(Contas.num(m.pesoInicialG))} cada. ` +
      `Total: ${Formato.moeda(preco * n)}.`;
  }

  function salvarCompra(e) {
    e.preventDefault();
    const m = modelo(), n = quantos();
    const preco = Math.max(0, Contas.num($("compraPreco").value)), data = $("compraData").value;
    const novos = Filamentos.comprar(m, Filamentos.proximosCodigos(UI.Rolos.lista(), n), { preco, data });
    const respostas = novos.map((r) => Storage.salvarItem("rolos", Storage.uid("rolo"), r));
    if ($("compraDespesa").checked) respostas.push(lancarDespesa(m, n, preco, data));
    if (!gravou(...respostas)) return;
    $("dlgCompra").close();
    UI.flash(n === 1 ? `${novos[0].nome} entrou no estoque.` : `${n} rolos entraram no estoque.`);
  }

  /** A mesma compra em Despesas, para não digitar duas vezes. */
  function lancarDespesa(r, qtd, valorUnit, data) {
    const nome = Filamentos.nomeDoTipo(r);
    const material = r.material && !Formato.semAcento(nome).includes(Formato.semAcento(r.material)) ? `${r.material} ` : "";
    return Storage.salvarItem("despesas", Storage.uid("desp"), {
      data: data || UI.isoLocal(new Date()), categoria: "Filamento", descricao: `${material}${nome}`,
      fornecedor: r.fornecedor || "", qtd, valorUnit });
  }

  // -------------------------------------------------------------- Etiqueta

  function etiquetas(rolos) {
    if (/^(localhost|127\.)|github\.io$/.test(location.hostname) &&
        !confirm(`O QR vai abrir ${location.origin}, que o celular pode não alcançar. O certo é imprimir pelo endereço do servidor de casa. Continuar assim mesmo?`)) return;
    const base = location.origin + location.pathname;
    $("etiquetas").innerHTML = rolos.map((r) => `
      <div class="etiqueta">
        ${QR.svg(`${base}#rolo=${r.id}`)}
        <div><strong>${escapeHtml(Filamentos.codigoDe(r) || r.nome)}</strong>
          <span>${escapeHtml(Filamentos.nomeDoTipo(r))}</span>
          <span>${escapeHtml([r.material, r.cor].filter(Boolean).join(" · "))}</span></div>
      </div>`).join("");
    if ($("dlgFicha").open) $("dlgFicha").close();       // a janela cobriria a impressão
    document.body.classList.add("imprimindo-etiquetas");
    window.addEventListener("afterprint", () => document.body.classList.remove("imprimindo-etiquetas"), { once: true });
    window.print();
  }

  // --------------------------------------------------------------- Eventos

  /** A etiqueta abre o app em #rolo=CODIGO. */
  function seguirEndereco() {
    const m = /^#rolo=([A-Za-z0-9_-]{1,64})$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, "", location.pathname + location.search);
    UI.showView("filaments");
    if (!abrir(m[1])) UI.flash("Este rolo não está neste aparelho. Confira a sincronização em Ajustes.");
  }

  function bind() {
    $("btnComprei").addEventListener("click", () => comprar());
    $("btnEtiquetas").addEventListener("click", () => etiquetas(UI.Rolos.lista().filter((r) => r.ativo !== false)));
    $("btnFichaPesar").addEventListener("click", abrirPesagem);
    $("btnFichaIgual").addEventListener("click", () => { $("dlgFicha").close(); comprar(aberto); });
    $("btnFichaAcabou").addEventListener("click", acabou);
    $("btnFichaEtiqueta").addEventListener("click", () => etiquetas([rolo()]));
    $("btnFichaEditar").addEventListener("click", () => { $("dlgFicha").close(); UI.Rolos.editar(aberto); });
    $("fichaExtrato").addEventListener("click", (e) => {
      const b = e.target.closest(".ficha-desfazer");
      if (b) desfazer(b.dataset.tipo, b.dataset.id);
    });
    $("formPesar").addEventListener("input", previaPesagem);
    $("formPesar").addEventListener("submit", salvarPesagem);
    $("compraTipo").addEventListener("change", precoDoModelo);
    $("compraQtd").addEventListener("input", previaCompra);
    $("compraPreco").addEventListener("input", previaCompra);
    $("formCompra").addEventListener("submit", salvarCompra);
    window.addEventListener("hashchange", seguirEndereco);
    seguirEndereco();
  }

  return { bind, abrir, acabou, comprar, lancarDespesa };
})();
