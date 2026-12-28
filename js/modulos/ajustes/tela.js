/* =========================================================================
   Calcula.AI — ajustes/tela.js
   Tela Ajustes: aplica os valores salvos (energia, mão de obra, extras e
   markup), mostra a conversa com o servidor, guarda a chave de acesso e
   cuida do backup em .json — exportar e importar.
   Público: UI.Settings.{ bind, applySaved, mostrarSync }
   ========================================================================= */

UI.Settings = (() => {
  const el = UI.el;
  const $ = UI.$;

  function applySaved() {
    const s = Storage.getSettings();
    el.valorKwh.value = s.valorKwh;
    el.valorHora.value = s.valorHora;
    el.prepMinutos.value = s.prepMinutos;
    el.custoEmbalagem.value = s.custoEmbalagem;
    el.custosExtras.value = s.custosExtras;

    const n = Storage.getNegocio();
    $("limiteEstoqueBaixo").value = n.limiteEstoqueBaixoPct;
    $("alertaTermino").value = n.alertaTerminoDias;

    // Migração: versões antigas guardavam markup como "50"/"100"/"custom".
    let markupVal = parseFloat(s.markup);
    if (!Number.isFinite(markupVal)) markupVal = parseFloat(s.markupCustom);
    if (!Number.isFinite(markupVal)) markupVal = 100;
    UI.Calc.syncMarkup(markupVal, "init");
  }

  /** Mostra, em português claro, em que pé está a conversa com o servidor. */
  function mostrarSync() {
    const alvo = $("estadoSync");
    if (!alvo) return;
    const e = Storage.estadoSync();
    $("chaveServidor").placeholder = Storage.getChave() ? "chave guardada neste aparelho" : "cole a chave aqui";
    const AVISOS = {
      "sem-servidor": "Só neste aparelho — servidor fora de alcance. O que você lançar fica guardado aqui e sobe quando ele voltar.",
      "sem-chave": Storage.getChave()
        ? "O servidor não aceitou a chave deste aparelho. Confira e guarde de novo."
        : "Falta a chave de acesso. Sem ela, este aparelho não troca dados com o servidor.",
      "erro": "O servidor respondeu, mas parte dos dados não foi sincronizada. Nada se perdeu aqui; vou tentar de novo em um minuto.",
    };
    if (AVISOS[e.situacao]) {
      alvo.className = "estado-sync off";
      alvo.textContent = AVISOS[e.situacao];
      return;
    }
    const hora = e.ultimaSync ? new Date(e.ultimaSync).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "agora";
    alvo.className = "estado-sync on";
    alvo.textContent = e.pendentes
      ? `Conectado ao servidor. ${e.pendentes} alteração(ões) esperando para subir.`
      : `Sincronizado com o servidor às ${hora}.`;
  }

  function bind() {
    $("btnSincronizar").addEventListener("click", async () => {
      $("btnSincronizar").disabled = true;
      const r = await Storage.sincronizar();   // a tela se atualiza pelo evento, em main.js
      if (r.trouxe.length) UI.flash(`Trouxe do servidor: ${r.trouxe.join(", ")}.`);
      else if (r.servidor) UI.flash("Tudo igual nos dois lados.");
      else UI.flash($("estadoSync").textContent);
      $("btnSincronizar").disabled = false;
    });

    $("formChave").addEventListener("submit", async (e) => {
      e.preventDefault();
      const nova = $("chaveServidor").value.trim();
      if (!nova) { $("chaveServidor").focus(); return; }
      Storage.saveChave(nova);
      $("chaveServidor").value = "";
      const r = await Storage.sincronizar();
      UI.flash(r.servidor ? "Chave aceita. Este aparelho está sincronizado." : $("estadoSync").textContent);
    });

    // Parâmetros de estoque: redesenham as telas que dependem deles.
    ["limiteEstoqueBaixo", "alertaTermino"].forEach((id) => {
      $(id).addEventListener("change", () => {
        Storage.saveNegocio({
          limiteEstoqueBaixoPct: Math.max(1, Math.min(90, parseFloat($("limiteEstoqueBaixo").value) || 20)),
          alertaTerminoDias: Math.max(1, Math.min(120, parseFloat($("alertaTermino").value) || 15)),
        });
        UI.Rolos.atualizar();
        UI.Painel.atualizar();
      });
    });

    $("btnExport").addEventListener("click", async () => {
      $("btnExport").disabled = true;
      try {
        await Storage.downloadExport();
        UI.flash("Backup exportado, com as fotos dos produtos.");
      } finally {
        $("btnExport").disabled = false;
      }
    });

    $("btnImportTrigger").addEventListener("click", () => $("btnImportFile").click());

    $("btnImportFile").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          if (!confirm("Restaurar este backup? Ele substitui os dados atuais neste aparelho e, na próxima sincronização, também no servidor e nos outros aparelhos.")) return;
          const r = await Storage.importAll(JSON.parse(reader.result));
          const fotos = r.fotos ? ` e ${r.fotos} foto(s)` : "";
          alert(`Backup importado: ${r.chaves} grupo(s) de dados${fotos}. A página será recarregada.`);
          location.reload();
        } catch (err) {
          alert(`Erro ao importar backup: ${err.message}`);
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });
  }

  return { bind, applySaved, mostrarSync };
})();
