/* =========================================================================
   Calcula.AI — ui/printers.js
   Tela Impressoras: catálogo de máquinas (consumo, valor de compra e vida
   útil) e o seletor que a calculadora usa. Cartões só de leitura; editar
   abre a janela #dlgImpressora.
   Público: UI.Printers.{ load, bind, atual, hint, renderSelect }
   ========================================================================= */

UI.Printers = (() => {
  const el = UI.el;
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;

  let perfis = [];
  let editando = null;

  function load() {
    perfis = Storage.getMachineProfiles();
    renderSelect();
    renderList();
  }

  function renderSelect() {
    const prev = el.machineProfileSelect.value;
    el.machineProfileSelect.innerHTML = perfis
      .map((p) => `<option value="${p.id}">${escapeHtml(p.nome)}</option>`).join("");
    if (perfis.some((p) => p.id === prev)) el.machineProfileSelect.value = prev;
    hint();
  }

  function hint() {
    const m = atual();
    el.machineHint.textContent = m ? `${m.potenciaW} W · ${Calculator.formatarMoeda(m.valorCompra)}` : "";
  }

  /** A impressora escolhida no seletor da calculadora. */
  function atual() {
    return perfis.find((p) => p.id === el.machineProfileSelect.value) || perfis[0];
  }

  function renderList() {
    const moeda = Calculator.formatarMoeda;
    el.machineList.innerHTML = perfis.map((p) => {
      const porHora = p.vidaUtilHoras > 0 ? p.valorCompra / p.vidaUtilHoras : 0;
      return `
      <article class="item-card" data-id="${p.id}">
        <header class="item-card-topo">
          <h3>${escapeHtml(p.nome)}</h3>
          <button type="button" class="btn btn-ghost btn-sm item-editar">Editar</button>
        </header>
        <dl class="item-card-numeros">
          <div><dt>Consumo</dt><dd>${p.potenciaW} W</dd></div>
          <div><dt>Valor de compra</dt><dd>${moeda(p.valorCompra)}</dd></div>
          <div><dt>Vida útil</dt><dd>${p.vidaUtilHoras > 0 ? `${p.vidaUtilHoras.toLocaleString("pt-BR")} h` : "—"}</dd></div>
          <div><dt>Depreciação</dt><dd>${porHora > 0 ? `${moeda(porHora)}/h` : "—"}</dd></div>
        </dl>
        ${p.vidaUtilHoras > 0 ? "" : '<p class="item-card-detalhe">Sem depreciação até você informar a vida útil.</p>'}
      </article>`;
    }).join("");
  }

  // ---------------------------------------------------------------- Janela

  function abrir(p) {
    editando = p || null;
    $("tituloImpressora").textContent = p ? "Editar impressora" : "Nova impressora";
    $("impNome").value = p ? p.nome : "";
    $("impPotencia").value = p ? p.potenciaW : "";
    $("impValor").value = p ? p.valorCompra : "";
    $("impVida").value = p ? p.vidaUtilHoras : 8000;   // estimativa de partida
    $("btnExcluirImpressora").hidden = !p;
    $("dlgImpressora").showModal();
  }

  function salvar(e) {
    e.preventDefault();
    const dados = {
      nome: $("impNome").value.trim() || "Sem nome",
      potenciaW: Math.max(0, parseFloat($("impPotencia").value) || 0),
      valorCompra: Math.max(0, parseFloat($("impValor").value) || 0),
      vidaUtilHoras: Math.max(0, parseFloat($("impVida").value) || 0),
    };
    if (editando) Object.assign(editando, dados);
    else perfis.push({ id: Storage.uid("machine"), ...dados });

    Storage.saveMachineProfiles(perfis);
    $("dlgImpressora").close();
    UI.flash(editando ? "Impressora atualizada." : "Impressora cadastrada.");
    editando = null;
    renderList();
    renderSelect();
    UI.recalc();
  }

  function excluir() {
    const profile = editando;
    if (!profile) return;
    if (perfis.length <= 1) {
      alert("Você precisa manter ao menos uma impressora cadastrada.");
      return;
    }
    if (!confirm(`Excluir "${profile.nome}"?`)) return;
    perfis = perfis.filter((p) => p.id !== profile.id);
    Storage.saveMachineProfiles(perfis);
    $("dlgImpressora").close();
    editando = null;
    renderList();
    renderSelect();
    UI.recalc();
  }

  function bind() {
    $("btnAddMachine").addEventListener("click", () => abrir(null));
    $("formImpressora").addEventListener("submit", salvar);
    $("btnExcluirImpressora").addEventListener("click", excluir);

    el.machineList.addEventListener("click", (e) => {
      if (!e.target.closest(".item-editar")) return;
      abrir(perfis.find((p) => p.id === e.target.closest(".item-card").dataset.id));
    });
  }

  return { load, bind, atual, hint, renderSelect };
})();
