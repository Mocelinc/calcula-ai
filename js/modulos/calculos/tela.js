/* =========================================================================
   Calcula.AI — calculos/tela.js
   Tela "Para confirmar": as peças que o PC fatiou e mandou para cá. Nada
   vira produto sozinho. A janela mostra o custo e a pessoa escolhe:
   cadastrar, ligar a um produto que já existe, descartar ou deixar para depois.

   O endereço #calculo=CODIGO abre a janela direto, e #calculos abre a lista:
   é assim que o programa do PC (pc/enviar.py) chama esta tela.
   Os cálculos moram só no servidor. Aqui eles não são guardados.
   Público: UI.Calculos.{ bind, load, atualizar, quantos }
   ========================================================================= */

UI.Calculos = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const moeda = Formato.moeda;

  let lista = [];
  /** O que a janela mostra. É uma cópia: a lista pode mudar por baixo dela. */
  let aberto = null;
  let ocupado = false;

  // ----------------------------------------------------------------- Lista

  async function load() {
    const veio = await Storage.calculos.listar();
    if (veio === null) return false;       // sem servidor ou sem chave: fica como estava
    lista = veio;
    mostrarContagem();
    render();
    return true;
  }

  function mostrarContagem() {
    document.querySelectorAll('.nav-item[data-view="calculos"]').forEach((b) => {
      b.hidden = !lista.length;
      b.querySelector(".nav-conta").textContent = lista.length;
    });
    $("contaMais").hidden = !lista.length;      // no celular a tela fica dentro de Mais
    $("contaMais").textContent = lista.length;
    UI.Hoje.atualizar();
  }

  function render() {
    $("vazioCalculos").hidden = lista.length > 0;
    $("listaCalculos").innerHTML = lista.map((c) => {
      const t = Calculos.somar(c);
      const problema = c.arquivos.find((a) => a.problema);
      const temNumeros = t.segundos > 0;
      return `
      <article class="item-card" data-id="${c.id}">
        <header class="item-card-topo">
          <h3>${escapeHtml(c.nome)}</h3>
          ${c.produtoId ? '<span class="selo selo-baixo">mudou</span>' : ""}
        </header>
        <p class="item-card-detalhe">${temNumeros
          ? `${Formato.tempo(t.segundos / 3600)} · ${Formato.gramas(t.gramas)} · ${Formato.plural(c.arquivos.length, "arquivo")}`
          : "Ainda sem tempo e peso"}</p>
        ${problema ? `<p class="item-card-detalhe calc-problema">${escapeHtml(Calculos.nomeDoArquivo(problema.nome))}: ${escapeHtml(problema.problema)}</p>` : ""}
        <div class="calc-acoes">
          ${temNumeros ? '<button type="button" class="btn btn-secondary btn-sm calc-abrir">Ver o custo</button>' : ""}
          <button type="button" class="btn btn-ghost btn-sm calc-descartar">${c.produtoId ? "Não mudar o produto" : "Foi só um cálculo"}</button>
        </div>
      </article>`;
    }).join("");
  }

  // ---------------------------------------------------------------- Janela

  function abrir(c) {
    const antes = (c.respondido && c.respondido.escolha) || {};
    aberto = { calculo: c, precoDigitado: {} };
    $("tituloCalculo").textContent = c.nome;
    $("calcNome").value = c.nome;
    $("calcUnidades").value = antes.unidades || 1;

    const mesas = Calculos.mesas(c);
    const variosArquivos = c.arquivos.length > 1;
    $("calcMesas").hidden = mesas.length < 2;
    $("corpoCalcMesas").innerHTML = mesas.map((m) => `
      <tr>
        <td><strong>${escapeHtml(variosArquivos ? Calculos.nomeDoArquivo(m.arquivo) : `Mesa ${m.mesa}`)}</strong>
          <span class="sub">${variosArquivos ? `mesa ${m.mesa} · ` : ""}${Formato.tempo(m.segundos / 3600)} · ${Formato.gramas(m.gramas)}</span></td>
        <td class="num"><input type="number" min="0" step="1" inputmode="numeric" class="calc-vezes" data-codigo="${escapeHtml(m.codigo)}"
          value="${(antes.vezes || {})[m.codigo] ?? 1}" aria-label="Quantas vezes imprime ${escapeHtml(m.codigo)}" /></td>
      </tr>`).join("");

    const rolos = UI.Rolos.lista();
    const escolhidos = antes.rolos || {};
    // Todas as cores do cálculo, mesmo as de mesas que ficarem de fora da soma.
    $("calcFilamentos").innerHTML = Calculos.somar(c).filamentos.map((f) => {
      const rolo = UI.Rolos.existe(escolhidos[f.chave]) ? escolhidos[f.chave] : Calculos.sugerirRolo(f, rolos);
      return `
      <div class="calc-filamento" data-chave="${escapeHtml(f.chave)}">
        <span class="calc-cor" style="background:${f.cor || "transparent"}" aria-hidden="true"></span>
        <span class="calc-gramas"></span>
        <select aria-label="Rolo usado para ${escapeHtml(f.material || "este filamento")} ${escapeHtml(Calculos.nomeDaCor(f.cor))}">
          <option value="">Escolha o rolo…</option>${UI.Rolos.opcoesHtml(rolo)}
        </select>
        <span class="calc-confira" hidden>Cor diferente da do projeto: confira o rolo.</span>
      </div>`;
    }).join("");

    const avisos = [...new Set(c.arquivos.flatMap((a) => [a.problema, ...a.avisos].filter(Boolean)))];
    $("calcAvisos").hidden = !avisos.length;
    $("calcAvisos").textContent = avisos.join(" · ");

    const ligado = UI.Produtos.produto(c.produtoId);
    $("calcProduto").innerHTML = `<option value="">Escolha o produto…</option>${UI.Produtos.opcoesHtml(ligado ? ligado.id : "")}`;
    $("btnCalcLigar").textContent = ligado ? "Atualizar o produto" : "Ligar a este produto";
    $("btnCalcLigar").classList.toggle("btn-primary", Boolean(ligado));
    $("btnCalcCadastrar").classList.toggle("btn-primary", !ligado);
    $("btnCalcDescartar").textContent = ligado ? "Não mudar o produto" : "Foi só um cálculo";
    mostrarMudanca(ligado);

    recalcular();
    if (!$("dlgCalculo").open) $("dlgCalculo").showModal();
  }

  /** Produto que já existe: o que mudou desde a última resposta. */
  function mostrarMudanca(ligado) {
    const antes = ligado && aberto.calculo.respondido && aberto.calculo.respondido.totais;
    $("calcMudanca").hidden = !antes;
    if (!antes) return;
    const agora = Calculos.somar(aberto.calculo);
    const diz = (rotulo, a, b, formato) => {
      const v = Calculos.variacao(a, b);
      return `${rotulo}: ${formato(a)} → ${formato(b)}${v === null ? "" : ` (${v > 0 ? "+" : ""}${Formato.pct(v)})`}`;
    };
    $("calcMudanca").textContent = `A peça de "${ligado.nome}" mudou. ` +
      `${diz("Tempo", antes.segundos, agora.segundos, (s) => Formato.tempo(s / 3600))}. ` +
      `${diz("Peso", antes.gramas, agora.gramas, Formato.gramas)}. O preço de venda não muda sozinho.`;
  }

  /** O que está escolhido na janela, pronto para a conta e para guardar. */
  function escolha() {
    const vezes = {}, rolos = {};
    document.querySelectorAll(".calc-vezes").forEach((i) => { vezes[i.dataset.codigo] = Contas.num(i.value); });
    document.querySelectorAll(".calc-filamento").forEach((d) => { rolos[d.dataset.chave] = d.querySelector("select").value; });
    return { unidades: Math.max(1, Math.round(Contas.num($("calcUnidades").value))), vezes, rolos };
  }

  function conta() {
    const e = escolha();
    const total = Calculos.somar(aberto.calculo, e.vezes);
    const precos = Object.fromEntries(total.filamentos.map((f) => [f.chave, e.rolos[f.chave] ? UI.Rolos.preco(e.rolos[f.chave]) : 0]));
    const maquina = UI.Printers.atual() || {};
    const s = Storage.getSettings();
    const r = Calculos.custo(total, e.unidades, precos, {
      potenciaW: maquina.potenciaW, valorCompraMaquina: maquina.valorCompra, vidaUtilHoras: maquina.vidaUtilHoras,
      valorKwh: s.valorKwh, prepMinutos: s.prepMinutos, valorHoraTrabalho: s.valorHora,
      custoEmbalagem: s.custoEmbalagem, custosExtras: s.custosExtras, markupPct: s.markup,
    });
    return { e, total, r, faltaRolo: total.filamentos.some((f) => !e.rolos[f.chave]) };
  }

  function recalcular() {
    const { e, total, r, faltaRolo } = conta();
    document.querySelectorAll(".calc-filamento").forEach((d) => {
      const f = total.filamentos.find((x) => x.chave === d.dataset.chave);
      d.hidden = !f;
      if (!f) return;
      d.querySelector(".calc-gramas").textContent = `${Formato.gramas(f.gramas)} ${f.material || ""}`;
      const rolo = UI.Rolos.rolo(e.rolos[f.chave]);
      d.querySelector(".calc-confira").hidden = !rolo || Calculos.corCombina(f, rolo);
    });
    const nada = !total.filamentos.length;
    $("calcCusto").textContent = nada || faltaRolo ? "—" : moeda(r.custoAjustado);
    $("calcPreco").textContent = nada || faltaRolo ? "—" : moeda(r.precoSugerido);
    $("calcTempo").textContent = Formato.tempo(r.tempoPorPecaH);
    $("calcPeso").textContent = Formato.gramas(r.pesoPorPecaG);
    $("calcDica").textContent = nada ? "Nenhuma mesa entra na conta. Coloque pelo menos uma vez."
      : faltaRolo ? "Escolha o rolo de cada cor para ver o custo."
      : e.unidades > 1 ? `Valores por unidade. O lote inteiro leva ${Formato.tempo(total.segundos / 3600)} e ${Formato.gramas(total.gramas)}.`
      : "O preço é a sugestão com a sua margem. Você define o valor na hora de vender.";
    $("btnCalcCadastrar").disabled = nada || faltaRolo;
    $("btnCalcLigar").disabled = nada || faltaRolo || !$("calcProduto").value;
  }

  // ------------------------------------------------------------- Respostas

  /**
   * Manda a resposta ao servidor. Produto primeiro, resposta depois: se a rede
   * cair no meio, o cálculo continua na lista e nada se perde.
   */
  async function responder(calculo, fazer, mensagem) {
    if (ocupado) return;
    ocupado = true;
    try {
      const veio = await fazer();
      if (veio === "mudou") {
        await load();
        const novo = lista.find((x) => x.id === calculo.id);
        if (!novo) $("dlgCalculo").close();
        else if ($("dlgCalculo").open) abrir(novo);
        UI.flash(novo ? "A peça foi fatiada de novo enquanto você olhava. Confira os números novos."
                      : "Este cálculo já foi respondido.");
        return;
      }
      if (veio !== "ok") {
        UI.flash("Não consegui falar com o servidor. O cálculo continua em Para confirmar.");
        return;
      }
      $("dlgCalculo").close();
      await load();
      UI.flash(mensagem);
    } finally {
      ocupado = false;
    }
  }

  /** @param {string} id produto que recebe os números; não existindo, é criado. */
  function gravarProduto(id, nome) {
    const { calculo } = aberto;
    const { e, total, r } = conta();
    return responder(calculo, async () => {
      // Confere antes de gravar: se a peça mudou, os números da tela não valem mais.
      const agora = await Storage.calculos.listar();
      if (agora === null) return "sem-servidor";
      const igual = agora.find((x) => x.id === calculo.id);
      if (!igual || igual.versao !== calculo.versao) return "mudou";
      UI.Produtos.salvarDoCalculo(id, nome, {
        custoMedio: r.custoAjustado,
        precoSugerido: r.precoSugerido,
        pesoG: r.pesoPorPecaG,
        tempoMin: Math.round(r.tempoPorPecaH * 60),
        bico: Calculos.bicoDe(calculo),        // junta na fila o que usa o mesmo bico
        filamentos: total.filamentos.map((f) => ({ roloId: e.rolos[f.chave], pesoUnitG: Math.round(f.gramas / e.unidades * 100) / 100 })),
      });
      return Storage.calculos.ligar(calculo, id, e);
    }, `"${nome}" ${UI.Produtos.produto(id) ? "atualizado" : "cadastrado"} com custo de ${moeda(r.custoAjustado)}.`);
  }

  function cadastrar() {
    const nome = $("calcNome").value.trim();
    if (!nome) { $("calcNome").focus(); UI.flash("Dê um nome para o produto."); return; }
    // O código vem do cálculo: dois toques ou dois aparelhos caem no mesmo produto.
    // Já ligado a um produto, "cadastrar" é pedir outro, então o código é novo.
    const id = aberto.calculo.produtoId ? Storage.uid("prod") : `prod_${aberto.calculo.id}`;
    gravarProduto(id, nome);
  }

  function ligar() {
    const p = UI.Produtos.produto($("calcProduto").value);
    if (p) gravarProduto(p.id, p.nome);
  }

  function descartar(calculo) {
    const ligado = UI.Produtos.produto(calculo.produtoId);
    // Quem já é produto continua ligado: só não leva os números novos.
    if (ligado) {
      responder(calculo, () => Storage.calculos.ligar(calculo, ligado.id, (calculo.respondido || {}).escolha || {}),
        `"${ligado.nome}" ficou como estava.`);
    } else {
      responder(calculo, () => Storage.calculos.descartar(calculo), `"${calculo.nome}" descartado.`);
    }
  }

  // --------------------------------------------------------------- Eventos

  /** O PC abre o app em #calculo=CODIGO ou #calculos. */
  async function seguirEndereco() {
    const m = /^#calculos?(?:=([A-Za-z0-9_-]{1,64}))?$/.exec(location.hash);
    if (!m) return;
    // Tira do endereço: recarregar a página não deve abrir a janela de novo.
    history.replaceState(null, "", location.pathname + location.search);
    if (!await load()) {
      UI.flash("Não consegui buscar os cálculos. Confira o servidor de casa em Ajustes.");
      return;
    }
    UI.showView("calculos");
    const c = lista.find((x) => x.id === m[1]);
    if (c && !$("dlgCalculo").open) abrir(c);
    else if (m[1] && !c) UI.flash("Este cálculo já foi respondido.");
  }

  function bind() {
    $("listaCalculos").addEventListener("click", (e) => {
      const card = e.target.closest(".item-card");
      const c = card && lista.find((x) => x.id === card.dataset.id);
      if (!c) return;
      if (e.target.closest(".calc-abrir")) abrir(c);
      if (e.target.closest(".calc-descartar")) descartar(c);
    });
    ["input", "change"].forEach((t) => $("formCalculo").addEventListener(t, recalcular));
    $("formCalculo").addEventListener("submit", (e) => e.preventDefault());
    $("btnCalcCadastrar").addEventListener("click", cadastrar);
    $("btnCalcLigar").addEventListener("click", ligar);
    $("btnCalcDescartar").addEventListener("click", () => descartar(aberto.calculo));
    window.addEventListener("hashchange", seguirEndereco);
    document.addEventListener("calculaai:sync", load);
    if (location.hash) seguirEndereco(); else load();
  }

  return { bind, load, atualizar: render, quantos: () => lista.length };
})();
