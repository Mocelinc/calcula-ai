/* =========================================================================
   Calcula.AI — filamentos/tela.js
   Tela Estoque: um cartão por rolo de filamento, só de leitura, com o
   peso restante em destaque. "Abrir" mostra o extrato (filamentos/ficha.js) e
   Editar abre a janela #dlgRolo. O peso restante nunca é digitado: ele é a
   soma do extrato.
   Público: UI.Rolos.{ load, bind, lista, rolo, preco, opcoesHtml, existe, primeiroId, estado,
                       novo, editar, atualizar }
   ========================================================================= */

UI.Rolos = (() => {
  const el = UI.el;
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;

  let rolos = [];
  let editando = null;
  let verGuardados = false;   // mostrar também os rolos que acabaram

  function load() {
    rolos = Storage.getRolos();
    render();
  }

  function registros() { return Storage.getRegistros(); }
  function config() { return Storage.getNegocio(); }

  function estado(rolo) { return Filamentos.estadoDoRolo(rolo, registros(), config(), Storage.getMovimentos()); }

  // --------------------------------------------------------------- Desenho

  const ROTULO = { ok: "ok", baixo: "estoque baixo", esgotado: "esgotado" };

  function render() {
    const guardados = rolos.filter((p) => p.ativo === false).length;
    $("btnVerGuardados").hidden = !guardados;
    $("btnVerGuardados").textContent = verGuardados ? "Esconder os que acabaram" : `Mostrar os que acabaram (${guardados})`;

    el.materialList.innerHTML = rolos.filter((p) => verGuardados || p.ativo !== false).map((p) => {
      const e = estado(p);
      const selo = p.ativo === false ? '<span class="selo">acabou</span>'
        : e.saldo < 0 ? '<span class="selo selo-esgotado">pese o rolo</span>'
        : e.acabando && e.status !== "esgotado"
        ? `<span class="selo selo-baixo">acaba em ~${Formato.plural(e.diasRestantes, "dia")}</span>`
        : `<span class="selo selo-${e.status}">${ROTULO[e.status]}</span>`;
      const sobre = [p.material, p.cor, p.marca].filter(Boolean).map(escapeHtml).join(" · ");
      const detalhe = [
        `de ${Formato.gramasInteiras(e.inicial)}`,
        `${Formato.moeda(e.custoKg)}/kg`,
        e.usado > 0 ? `${Formato.gramasInteiras(e.usado)} usados` : "",
        p.dataCompra ? `comprado em ${Formato.diaMesAno(p.dataCompra)}` : "",
      ].filter(Boolean).join(" · ");
      return `
      <article class="item-card rolo-item" data-id="${p.id}">
        <header class="item-card-topo">
          <div>
            <h3>${escapeHtml(p.nome)}</h3>
            ${sobre ? `<span class="sub">${sobre}</span>` : ""}
          </div>
          <div class="item-card-botoes">
            <button type="button" class="btn btn-secondary btn-sm rolo-abrir">Abrir</button>
            <button type="button" class="btn btn-ghost btn-sm item-editar">Editar</button>
          </div>
        </header>
        <div class="rolo-qtd">
          <strong>${Formato.gramasInteiras(e.saldo)}</strong>
          ${selo}
        </div>
        <div class="barra-estoque" title="${Formato.pct(e.pct)} restante">
          <div class="barra-estoque-fill nivel-${e.acabando && e.status === "ok" ? "baixo" : e.status}" style="width:${Math.max(0, Math.min(100, e.pct))}%"></div>
        </div>
        <p class="item-card-detalhe">${detalhe}</p>
      </article>`;
    }).join("");

    renderResumo();
  }

  /** Faixa de resumo no topo: quanto de filamento existe e quanto vale. */
  function renderResumo() {
    const alvo = $("resumoEstoque");
    if (!alvo) return;
    let gramas = 0, valor = 0, baixos = 0;
    const emEstoque = rolos.filter((p) => p.ativo !== false);
    emEstoque.forEach((p) => {
      const e = estado(p);
      gramas += e.restante;
      valor += e.valorRestante;
      if (e.pedeAtencao) baixos++;
    });
    alvo.innerHTML = `
      <div class="resumo-item"><span>Rolos</span><strong>${emEstoque.length}</strong></div>
      <div class="resumo-item"><span>Filamento em estoque</span><strong>${Formato.quilos(gramas)}</strong></div>
      <div class="resumo-item"><span>Valor parado</span><strong>${Formato.moeda(valor)}</strong></div>
      <div class="resumo-item ${baixos ? "atencao" : ""}"><span>Precisam de atenção</span><strong>${baixos}</strong></div>`;
  }

  // ------------------------------------------- Consultas dos outros módulos

  function lista() { return rolos; }
  function rolo(id) { return rolos.find((p) => p.id === id); }
  function preco(id) { return Filamentos.custoPorKg(rolo(id)); }
  function existe(id) { return rolos.some((p) => p.id === id); }
  function primeiroId() { const r = rolos.find((p) => p.ativo !== false) || rolos[0]; return r ? r.id : ""; }

  /** Rolo que acabou só aparece se for o escolhido; o excluído aparece como tal, em vez de virar outro. */
  function opcoesHtml(selecionado) {
    const sumiu = selecionado && !existe(selecionado) ? `<option value="${escapeHtml(selecionado)}" selected>Rolo excluído</option>` : "";
    return sumiu + rolos.filter((p) => p.ativo !== false || p.id === selecionado).map((p) => {
      const e = estado(p);
      const sufixo = p.ativo === false ? " (acabou)" : e.status === "esgotado" ? " (esgotado)" : "";
      return `<option value="${p.id}"${p.id === selecionado ? " selected" : ""}>${escapeHtml(p.nome)}${sufixo}</option>`;
    }).join("");
  }

  // ---------------------------------------------------------------- Janela

  function abrir(r) {
    editando = r || null;
    $("tituloRolo").textContent = r ? "Editar rolo" : "Novo rolo";
    $("roloNome").value = r ? r.nome : `${Filamentos.proximosCodigos(rolos, 1)[0]} `;
    $("campoRoloDespesa").hidden = Boolean(r);
    $("roloDespesa").checked = !r;
    $("roloMaterial").value = r ? (r.material || "") : "PLA";
    $("roloCor").value = r ? (r.cor || "") : "";
    $("roloMarca").value = r ? (r.marca || "") : "";
    $("roloPeso").value = r ? r.pesoInicialG : 1000;
    $("roloCusto").value = r ? r.custoTotal : "";
    $("roloData").value = r ? (r.dataCompra || "") : UI.isoLocal(new Date());
    $("roloFornecedor").value = r ? (r.fornecedor || "") : "";
    $("btnExcluirRolo").hidden = !r || r.ativo === false;
    $("btnExcluirRolo").textContent = r && temHistorico(r) ? "Acabou" : "Excluir rolo";
    $("dlgRolo").showModal();
  }

  function temHistorico(r) {
    return Storage.getRegistros().some((reg) => Impressoes.filamentosDe(reg).some((f) => f.roloId === r.id)) ||
      Storage.getMovimentos().some((m) => m.roloId === r.id);
  }

  function salvar(e) {
    e.preventDefault();
    const dados = {
      nome: $("roloNome").value.trim() || "Sem nome",
      material: $("roloMaterial").value.trim(),
      cor: $("roloCor").value.trim(),
      marca: $("roloMarca").value.trim(),
      pesoInicialG: Math.max(0, parseFloat($("roloPeso").value) || 0),
      custoTotal: Math.max(0, parseFloat($("roloCusto").value) || 0),
      dataCompra: $("roloData").value,
      fornecedor: $("roloFornecedor").value.trim(),
    };
    // O código fica no campo próprio, para continuar valendo se o nome mudar.
    dados.codigo = Filamentos.codigoDe({ codigo: editando && editando.codigo, nome: dados.nome });
    if (editando) Storage.salvarItem("rolos", editando.id, dados, editando);
    else {
      Storage.salvarItem("rolos", Storage.uid("rolo"), { ativo: true, ...dados });
      if ($("roloDespesa").checked && dados.custoTotal > 0) UI.Ficha.lancarDespesa(dados, 1, dados.custoTotal, dados.dataCompra);
    }

    $("dlgRolo").close();
    UI.flash(editando ? "Rolo atualizado." : "Rolo cadastrado.");
    editando = null;
    UI.recarregarDados(["rolos"]);
  }

  /** Rolo com história não se apaga: ele é dado como acabado, na ficha. */
  function excluir() {
    const p = editando;
    if (!p) return;
    if (temHistorico(p)) {
      $("dlgRolo").close();
      editando = null;
      UI.Ficha.abrir(p.id);
      UI.Ficha.acabou();
      return;
    }
    if (rolos.length <= 1) {
      alert("Você precisa manter ao menos um rolo cadastrado.");
      return;
    }
    if (!confirm(`Excluir "${p.nome}"?`)) return;
    Storage.removerItem("rolos", p.id);
    $("dlgRolo").close();
    editando = null;
    load();
    UI.MaterialRows.refresh();
    UI.recalc();
  }

  // --------------------------------------------------------------- Eventos

  function bind() {
    $("btnAddMaterial").addEventListener("click", () => abrir(null));
    $("formRolo").addEventListener("submit", salvar);
    $("btnExcluirRolo").addEventListener("click", excluir);

    el.materialList.addEventListener("click", (e) => {
      const card = e.target.closest(".item-card");
      if (e.target.closest(".item-editar")) abrir(rolo(card.dataset.id));
      if (e.target.closest(".rolo-abrir")) UI.Ficha.abrir(card.dataset.id);
    });
    $("btnVerGuardados").addEventListener("click", () => { verGuardados = !verGuardados; render(); });
  }

  /** Redesenha quando outra tela mexe no consumo (um registro novo, por exemplo). */
  function atualizar() { render(); }

  return { load, bind, lista, rolo, preco, opcoesHtml, existe, primeiroId, estado,
           novo: () => abrir(null), editar: (id) => abrir(rolo(id)), atualizar };
})();
