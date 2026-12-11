/* =========================================================================
   Calcula.AI — ui/rolos.js
   Tela Estoque: um cartão por rolo de filamento, só de leitura, com o
   peso restante em destaque. Editar abre a janela #dlgRolo. O peso
   restante nunca é digitado — ele sai do peso inicial menos o que as
   impressões registradas consumiram.
   Público: UI.Rolos.{ load, bind, lista, rolo, preco, opcoesHtml, existe, primeiroId, estado }
   ========================================================================= */

UI.Rolos = (() => {
  const el = UI.el;
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;

  let rolos = [];
  let editando = null;

  function load() {
    rolos = Storage.getRolos();
    render();
  }

  function registros() { return Storage.getRegistros(); }
  function config() { return Storage.getNegocio(); }

  function estado(rolo) { return Negocio.estadoDoRolo(rolo, registros(), config()); }

  // --------------------------------------------------------------- Desenho

  const ROTULO = { ok: "ok", baixo: "estoque baixo", esgotado: "esgotado" };

  function dataCurta(iso) {
    if (!iso) return "";
    const [a, m, d] = iso.split("-");
    return `${d}/${m}/${a.slice(2)}`;
  }

  function render() {
    const regs = registros();
    const cfg = config();

    el.materialList.innerHTML = rolos.map((p) => {
      const e = Negocio.estadoDoRolo(p, regs, cfg);
      const acabando = e.diasRestantes !== null && e.diasRestantes <= cfg.alertaTerminoDias;
      const selo = acabando && e.status !== "esgotado"
        ? `<span class="selo selo-baixo">acaba em ~${e.diasRestantes} dia${e.diasRestantes === 1 ? "" : "s"}</span>`
        : `<span class="selo selo-${e.status}">${ROTULO[e.status]}</span>`;
      const sobre = [p.material, p.cor, p.marca].filter(Boolean).map(escapeHtml).join(" · ");
      const detalhe = [
        `de ${e.inicial.toFixed(0)} g`,
        `${Calculator.formatarMoeda(e.custoKg)}/kg`,
        e.usado > 0 ? `${e.usado.toFixed(0)} g usados` : "",
        p.dataCompra ? `comprado em ${dataCurta(p.dataCompra)}` : "",
      ].filter(Boolean).join(" · ");
      return `
      <article class="item-card rolo-item" data-id="${p.id}">
        <header class="item-card-topo">
          <div>
            <h3>${escapeHtml(p.nome)}</h3>
            ${sobre ? `<span class="sub">${sobre}</span>` : ""}
          </div>
          <button type="button" class="btn btn-ghost btn-sm item-editar">Editar</button>
        </header>
        <div class="rolo-qtd">
          <strong>${e.restante.toFixed(0)} g</strong>
          ${selo}
        </div>
        <div class="barra-estoque" title="${e.pct.toFixed(0)}% restante">
          <div class="barra-estoque-fill nivel-${acabando && e.status === "ok" ? "baixo" : e.status}" style="width:${Math.max(0, Math.min(100, e.pct))}%"></div>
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
    const regs = registros(), cfg = config();
    let gramas = 0, valor = 0, baixos = 0;
    rolos.forEach((p) => {
      const e = Negocio.estadoDoRolo(p, regs, cfg);
      gramas += e.restante;
      valor += e.restante * e.custoG;
      const acabando = e.diasRestantes !== null && e.diasRestantes <= cfg.alertaTerminoDias;
      if (e.status !== "ok" || acabando) baixos++;
    });
    alvo.innerHTML = `
      <div class="resumo-item"><span>Rolos</span><strong>${rolos.length}</strong></div>
      <div class="resumo-item"><span>Filamento em estoque</span><strong>${(gramas / 1000).toFixed(2).replace(".", ",")} kg</strong></div>
      <div class="resumo-item"><span>Valor parado</span><strong>${Calculator.formatarMoeda(valor)}</strong></div>
      <div class="resumo-item ${baixos ? "atencao" : ""}"><span>Precisam de atenção</span><strong>${baixos}</strong></div>`;
  }

  // ------------------------------------------- Consultas dos outros módulos

  function lista() { return rolos; }
  function rolo(id) { return rolos.find((p) => p.id === id); }
  function preco(id) { return Negocio.custoPorKg(rolo(id)); }
  function existe(id) { return rolos.some((p) => p.id === id); }
  function primeiroId() { return rolos[0] ? rolos[0].id : ""; }

  function opcoesHtml(selecionado) {
    return rolos.map((p) => {
      const e = estado(p);
      const sufixo = e.status === "esgotado" ? " (esgotado)" : "";
      return `<option value="${p.id}"${p.id === selecionado ? " selected" : ""}>${escapeHtml(p.nome)}${sufixo}</option>`;
    }).join("");
  }

  // ---------------------------------------------------------------- Janela

  function abrir(r) {
    editando = r || null;
    $("tituloRolo").textContent = r ? "Editar rolo" : "Novo rolo";
    $("roloNome").value = r ? r.nome : "";
    $("roloMaterial").value = r ? (r.material || "") : "PLA";
    $("roloCor").value = r ? (r.cor || "") : "";
    $("roloMarca").value = r ? (r.marca || "") : "";
    $("roloPeso").value = r ? r.pesoInicialG : 1000;
    $("roloCusto").value = r ? r.custoTotal : "";
    $("roloData").value = r ? (r.dataCompra || "") : UI.isoLocal(new Date());
    $("roloFornecedor").value = r ? (r.fornecedor || "") : "";
    $("btnExcluirRolo").hidden = !r;
    $("dlgRolo").showModal();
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
    if (editando) Object.assign(editando, dados);
    else rolos.push({ id: Storage.uid("rolo"), ativo: true, ...dados });

    Storage.saveRolos(rolos);
    $("dlgRolo").close();
    UI.flash(editando ? "Rolo atualizado." : "Rolo cadastrado.");
    editando = null;
    render();
    UI.MaterialRows.refresh();
    UI.recalc();
  }

  function excluir() {
    const p = editando;
    if (!p) return;
    if (rolos.length <= 1) {
      alert("Você precisa manter ao menos um rolo cadastrado.");
      return;
    }
    const usos = Storage.getRegistros().filter((r) => Negocio.filamentosDe(r).some((f) => f.roloId === p.id)).length;
    const aviso = usos
      ? `"${p.nome}" aparece em ${usos} registro${usos === 1 ? "" : "s"} de impressão. Excluir o rolo mantém os registros, mas eles ficam sem filamento. Continuar?`
      : `Excluir "${p.nome}"?`;
    if (!confirm(aviso)) return;
    rolos = rolos.filter((r) => r.id !== p.id);
    Storage.saveRolos(rolos);
    $("dlgRolo").close();
    editando = null;
    render();
    UI.MaterialRows.refresh();
    UI.recalc();
  }

  // --------------------------------------------------------------- Eventos

  function bind() {
    $("btnAddMaterial").addEventListener("click", () => abrir(null));
    $("formRolo").addEventListener("submit", salvar);
    $("btnExcluirRolo").addEventListener("click", excluir);

    el.materialList.addEventListener("click", (e) => {
      if (!e.target.closest(".item-editar")) return;
      abrir(rolo(e.target.closest(".item-card").dataset.id));
    });
  }

  /** Redesenha quando outra tela mexe no consumo (um registro novo, por exemplo). */
  function atualizar() { render(); }

  return { load, bind, lista, rolo, preco, opcoesHtml, existe, primeiroId, estado, atualizar };
})();
