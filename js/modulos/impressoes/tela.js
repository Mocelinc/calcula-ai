/* =========================================================================
   Calcula.AI — impressoes/tela.js
   Tela Vendas e impressões: cada linha é uma impressão que aconteceu.
   É ela que amarra o resto — consome gramas do rolo, usa o custo do
   produto e alimenta o faturamento. Uso pessoal entra aqui também, mas
   só como consumo: não vira receita nem lucro. Vender parte de um lote
   pronto é a janela de vender.js.
   Público: UI.Vendas.{ load, bind, atualizarListas, registros, atualizar, abrir, recebi, desfazer }
   ========================================================================= */

UI.Vendas = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const moeda = Formato.moeda;

  let registros = [];
  let editando = null;
  let filtro = "";   // "" | "venda" | "pessoal" | "guardado" | "falha" | "receber" | "desfeitos"
  let pesoDigitado = false;
  let periodoLigado = false;

  function load() {
    registros = UI.Pedidos.registros();   // com o pagamento dos pedidos já aplicado
    if (!periodoLigado && $("periodoVendas")) {
      UI.ligarPeriodo({
        chips: $("periodoVendas"), de: $("vendaDe"), ate: $("vendaAte"),
        livre: $("periodoLivreVendas"), aoMudar: render,
      });
      periodoLigado = true;
    }
    render();
  }

  function lista() { return registros; }

  // -------------------------------------------------------------- Filtros

  function filtrados() {
    const de = $("vendaDe").value, ate = $("vendaAte").value;
    const saidas = Impressoes.saidasDosLotes(registros);
    return registros
      .filter((r) => Contas.dentroDoPeriodo(r.data, de, ate))
      .filter((r) => Impressoes.vale(r) === (filtro !== "desfeitos"))
      .filter((r) => {
        if (filtro === "guardado") return r.tipo === "guardado" && Impressoes.restaNoLote(r, saidas) > 0;
        if (["venda", "pessoal", "falha"].includes(filtro)) return r.tipo === filtro;
        if (filtro === "receber") return r.tipo === "venda" && r.statusPagamento !== "pago";
        return true;
      })
      .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  }

  // --------------------------------------------------------------- Desenho

  const SELO_TIPO = {
    pessoal: '<span class="selo selo-pessoal">uso pessoal</span>',
    guardado: '<span class="selo selo-premium">ainda não vendi</span>',
    falha: '<span class="selo selo-esgotado">falhou</span>',
  };
  const SELO_PGTO = { pago: "Pago", pendente: "Pendente", parcial: "Parcial" };

  function render() {
    const corpo = $("corpoVendas");
    if (!corpo) return;
    const linhas = filtrados();
    $("vazioVendas").hidden = linhas.length > 0;

    const rolos = UI.Rolos.lista();
    const saidas = Impressoes.saidasDosLotes(registros);
    corpo.innerHTML = linhas.map((reg) => {
      const prod = UI.Produtos.produto(reg.produtoId);
      const t = Impressoes.totaisDoRegistro(reg, rolos);
      const venda = reg.tipo === "venda";
      const fils = t.filamentos.map((f) => {
        const r = UI.Rolos.rolo(f.roloId);
        return r ? r.nome : "—";
      });
      const lote = reg.origemId && registros.find((r) => r.id === reg.origemId);
      const filamentoTexto = reg.origemId ? (lote ? `do lote de ${Formato.diaMes(lote.data)}` : "de um lote pronto")
        : fils.length > 1 ? `${fils.length} filamentos` : (fils[0] || "—");
      const nome = prod ? prod.nome : reg.produtoNome || "Sem produto";
      const vale = Impressoes.vale(reg);
      const guardado = reg.tipo === "guardado";
      const resta = guardado ? Impressoes.restaNoLote(reg, saidas) : 0;
      const selo = venda ? "" : guardado && vale && resta <= 0
        ? ` <span class="selo ${resta < 0 ? "selo-esgotado" : ""}">${resta < 0 ? `vendeu ${-resta} a mais` : "tudo vendido"}</span>` : ` ${SELO_TIPO[reg.tipo] || SELO_TIPO.pessoal}`;
      const extras = [reg.detalhe, reg.pedidoId ? "pedido" : "", reg.motivo].filter(Boolean).map((x) => ` · ${escapeHtml(x)}`).join("");
      return `
        <tr data-id="${reg.id}" class="${venda || guardado ? "" : "linha-pessoal"}">
          <td>${Formato.diaMes(reg.data)}</td>
          <td>
            <div class="celula-produto">
              ${UI.Produtos.miniaturaHtml(prod)}
              <div>
                <strong>${escapeHtml(nome)}</strong>${selo}
                <span class="sub" title="${escapeHtml(fils.join(", "))}">${escapeHtml(filamentoTexto)} · ${Formato.gramasInteiras(t.pesoTotalG)}${extras}</span>
                ${guardado && vale && resta > 0 ? '<button type="button" class="btn btn-secondary btn-sm venda-vendi">Vendi</button>' : ""}
              </div>
            </div>
          </td>
          <td>${escapeHtml(reg.cliente || "—")}</td>
          <td class="num">${reg.tipo === "falha" ? "—" : guardado && vale && resta !== t.qtd ? `${Math.max(0, resta)} de ${t.qtd}` : t.qtd}</td>
          <td class="num">${moeda(t.custoTotal)}</td>
          <td class="num">${venda ? `<strong>${moeda(t.valorTotal)}</strong>` : "—"}</td>
          <td class="num ${venda ? (t.lucro < 0 ? "ruim" : "boa") : ""}">${venda ? moeda(t.lucro) : "—"}</td>
          <td>${venda ? `<span class="selo selo-${reg.statusPagamento}">${SELO_PGTO[reg.statusPagamento] || "—"}</span>` : "—"}</td>
          <td class="acoes">
            ${vale ? `
            <button type="button" class="btn btn-icon btn-ghost venda-editar" title="Editar" aria-label="Editar registro">${UI.icone("editar")}</button>
            <button type="button" class="btn btn-icon btn-ghost venda-desfazer" title="Desfazer" aria-label="Desfazer registro">${UI.icone("desfazer")}</button>` : `
            <button type="button" class="btn btn-ghost btn-sm venda-refazer">Valer de novo</button>
            <button type="button" class="btn btn-icon btn-ghost btn-danger venda-excluir" title="Excluir de vez" aria-label="Excluir registro de vez">${UI.icone("excluir")}</button>`}
          </td>
        </tr>`;
    }).join("");
    UI.Produtos.hidratarFotos(corpo);

    renderResumo(linhas);
  }

  function renderResumo(linhas) {
    const alvo = $("resumoVendas");
    if (!alvo) return;
    const de = $("vendaDe").value, ate = $("vendaAte").value;
    const ind = Resultados.indicadores(registros, Storage.getDespesas(), UI.Rolos.lista(), de, ate);
    alvo.innerHTML = `
      <div class="resumo-item"><span>Faturamento</span><strong>${moeda(ind.faturamento)}</strong></div>
      <div class="resumo-item"><span>Recebido</span><strong class="boa">${moeda(ind.recebido)}</strong></div>
      <div class="resumo-item ${ind.aReceber > 0 ? "atencao" : ""}"><span>A receber</span><strong>${moeda(ind.aReceber)}</strong></div>
      <div class="resumo-item"><span>Lucro das vendas</span><strong>${moeda(ind.lucroVendas)}</strong></div>
      <div class="resumo-item"><span>Filamento usado</span><strong>${Formato.quilos(ind.pesoTotal)}</strong></div>`;
  }

  // ---------------------------------------------------------------- Janela

  function atualizarListas() {
    if (!$("vendaProduto")) return;
    const prodAtual = $("vendaProduto").value;
    $("vendaProduto").innerHTML = '<option value="">— sem produto —</option>' + UI.Produtos.opcoesHtml(prodAtual);
    // As linhas de filamento acompanham mudanças no estoque sem perder a escolha.
    $("vendaFilamentos").querySelectorAll(".vf-rolo").forEach((sel) => {
      const atual = sel.value;
      sel.innerHTML = UI.Rolos.opcoesHtml(atual || UI.Rolos.primeiroId());
    });
    render();
  }

  // ------------------------------------------- Linhas de filamento da peça
  // Uma impressão pode usar mais de um rolo — peça de duas cores, troca de
  // filamento no meio. Cada linha é um rolo com o peso que ele entrou.

  function linhaFilamento(roloId, pesoG) {
    const div = document.createElement("div");
    div.className = "venda-filamento";
    div.innerHTML = `
      <select class="vf-rolo" aria-label="Rolo usado">${UI.Rolos.opcoesHtml(roloId)}</select>
      <input type="number" class="vf-peso" min="0" step="0.1" value="${pesoG}" aria-label="Peso por peça (g)" />
      <button type="button" class="btn btn-icon btn-ghost vf-remover" title="Remover filamento" aria-label="Remover filamento">${UI.icone("fechar")}</button>`;
    $("vendaFilamentos").appendChild(div);
  }

  function montarFilamentos(fils) {
    $("vendaFilamentos").innerHTML = "";
    pesoDigitado = false;
    if (!fils.length) linhaFilamento(UI.Rolos.primeiroId(), 0);
    else fils.forEach((f) => linhaFilamento(f.roloId, f.pesoUnitG));
  }

  function lerFilamentos() {
    return [...$("vendaFilamentos").querySelectorAll(".venda-filamento")].map((l) => ({
      roloId: l.querySelector(".vf-rolo").value,
      pesoUnitG: Math.max(0, parseFloat(l.querySelector(".vf-peso").value) || 0),
    })).filter((f) => f.roloId);
  }

  function abrir(reg) {
    editando = reg || null;
    $("tituloVenda").textContent = reg ? "Editar registro" : "Registrar impressão";
    $("vendaProduto").innerHTML = '<option value="">— sem produto —</option>' + UI.Produtos.opcoesHtml(reg ? reg.produtoId : "");
    // Produto excluído continua com o nome dele, em vez de virar "sem produto".
    if (reg && reg.produtoId && !UI.Produtos.produto(reg.produtoId)) {
      $("vendaProduto").add(new Option(`${reg.produtoNome || "Produto"} (excluído)`, reg.produtoId, true, true));
    }
    montarFilamentos(reg ? Impressoes.filamentosDe(reg) : []);
    fotoDoProduto();

    $("vendaData").value = reg ? reg.data : UI.isoLocal(new Date());
    $("vendaTipo").value = reg ? reg.tipo : "venda";
    $("vendaCliente").value = reg ? (reg.cliente || "") : "";
    $("vendaQtd").value = reg ? reg.qtd : 1;
    $("vendaCusto").value = reg ? reg.custoUnit : 0;
    $("vendaPreco").value = reg ? reg.precoUnit : 0;
    $("vendaStatus").value = reg ? (reg.statusPagamento || "pago") : "pago";
    $("vendaRecebido").value = reg && reg.valorRecebido ? reg.valorRecebido : "";
    // Lote que já teve venda, e venda que saiu de um lote, não trocam de tipo nem de filamento.
    const doLote = Boolean(reg && reg.origemId);
    $("vendaTipo").disabled = doLote || vendidas() > 0;
    $("vendaProduto").disabled = doLote;
    $("campoFilamentos").hidden = doLote;

    aplicarTipo();
    previa();
    $("dlgVenda").showModal();
  }

  /** Quantas peças do lote aberto na janela já foram vendidas. */
  function vendidas() { return editando ? Impressoes.saidasDosLotes(registros).get(editando.id) || 0 : 0; }

  /** Miniatura do produto escolhido, ao lado da lista, para conferir de olho. */
  function fotoDoProduto() {
    const alvo = $("vendaProdutoFoto");
    if (!alvo) return;
    alvo.innerHTML = UI.Produtos.miniaturaHtml(UI.Produtos.produto($("vendaProduto").value));
    UI.Produtos.hidratarFotos(alvo);
  }

  /** Uso pessoal não tem preço nem pagamento: os campos somem. */
  function aplicarTipo() {
    const venda = $("vendaTipo").value === "venda";
    $("campoPreco").hidden = !venda;
    $("campoPagamento").hidden = !venda;
    $("campoRecebido").hidden = !venda || $("vendaStatus").value !== "parcial";
    aplicarGuardarPreco();
  }

  /**
   * A oferta de guardar o preço só faz sentido quando é venda e o produto
   * escolhido ainda não tem preço cadastrado — que é o caso de quem salvou
   * o produto pela calculadora, com custo mas sem preço.
   */
  function aplicarGuardarPreco() {
    const campo = $("campoGuardarPreco");
    if (!campo) return;
    const p = UI.Produtos.produto($("vendaProduto").value);
    const cabe = $("vendaTipo").value === "venda" && p && !p.precoPadrao;
    campo.hidden = !cabe;
    if (cabe) $("vendaGuardarPreco").checked = true;
  }

  /** Mostra, antes de salvar, o que aquele registro vai significar. */
  function previa() {
    const reg = lerFormulario();
    const rolos = UI.Rolos.lista();
    const t = Impressoes.totaisDoRegistro(reg, rolos);
    const partes = [`${Formato.gramasInteiras(t.pesoTotalG)} de filamento`,
                    `material ${moeda(t.custoMaterialTotal)}`,
                    `custo ${moeda(t.custoTotal)}`];
    if (reg.tipo === "venda") {
      partes.push(`valor ${moeda(t.valorTotal)}`);
      partes.push(`lucro ${moeda(t.lucro)} (${Formato.pct(t.margem)})`);
      if (reg.statusPagamento === "parcial") partes.push(`falta receber ${moeda(t.valorTotal - Impressoes.recebidoDe(reg, t.valorTotal))}`);
    }

    // Quanto sobra em cada rolo depois deste registro. Se estiver editando,
    // devolve antes o que o registro antigo já tinha consumido.
    const sobras = [...new Set(reg.filamentos.map((f) => f.roloId))].map((id) => {
      const rolo = UI.Rolos.rolo(id);
      if (!rolo) return null;
      const e = UI.Rolos.estado(rolo);
      const devolver = editando ? Impressoes.gramasDoRolo(editando, id) : 0;
      const sobra = e.saldo + devolver - Impressoes.gramasDoRolo(reg, id);
      return `${rolo.nome}: ${Formato.gramasInteiras(sobra)}`;
    }).filter(Boolean);

    $("previaVenda").textContent = partes.join(" · ") + (sobras.length ? ` — sobra ${sobras.join(", ")}` : "");
  }

  function lerFormulario() {
    const doLote = editando && editando.origemId;
    const parcial = $("vendaStatus").value === "parcial" && $("vendaTipo").value === "venda";
    return {
      data: $("vendaData").value,
      tipo: $("vendaTipo").value,
      cliente: $("vendaCliente").value.trim(),
      produtoId: $("vendaProduto").value,
      filamentos: doLote ? [] : Impressoes.congelarCusto(lerFilamentos(), UI.Rolos.lista(), editando && editando.filamentos),
      ...(doLote ? { origemId: editando.origemId, pesoUnitG: editando.pesoUnitG, custoMaterialUnit: editando.custoMaterialUnit } : {}),
      qtd: Math.max(1, parseInt($("vendaQtd").value, 10) || 1),
      custoUnit: Math.max(0, parseFloat($("vendaCusto").value) || 0),
      precoUnit: Math.max(0, parseFloat($("vendaPreco").value) || 0),
      statusPagamento: $("vendaStatus").value,
      valorRecebido: parcial ? Math.max(0, Contas.num($("vendaRecebido").value)) : undefined,
    };
  }

  function salvar(e) {
    e.preventDefault();
    const dados = lerFormulario();
    if (dados.qtd < vendidas()) { UI.flash(`Deste lote já saíram ${vendidas()} peças. A quantidade não pode ser menor que isso.`); return; }
    const prod = UI.Produtos.produto(dados.produtoId);
    if (dados.tipo === "venda") dados.clienteId = UI.Clientes.codigoDe(dados.cliente);
    dados.produtoNome = prod ? prod.nome : (editando && editando.produtoId === dados.produtoId && editando.produtoNome) || "";
    // O tempo de impressão é o do produto no dia. Corrigir o registro não o muda.
    if (!editando || editando.produtoId !== dados.produtoId) dados.tempoMin = (prod && prod.tempoMin) || undefined;

    Storage.salvarItem("registros", editando ? editando.id : Storage.uid("reg"), dados, editando);

    // O preço definido aqui pode virar o preço padrão do produto, para a
    // próxima venda já vir preenchida.
    if (prod && dados.tipo === "venda" && dados.precoUnit > 0 &&
        !$("campoGuardarPreco").hidden && $("vendaGuardarPreco").checked) {
      UI.Produtos.definirPreco(prod.id, dados.precoUnit);
    }

    $("dlgVenda").close();
    editando = null;
    UI.recarregarDados(["registros"]);   // estoque, custo médio, pedidos e painel dependem dele
    UI.flash("Registro salvo.");
  }

  /** O registro sai das contas e o filamento volta. Ele continua no histórico. */
  function desfazer(id) {
    const reg = Storage.getRegistros().find((r) => r.id === id);
    if (!reg) return;
    if (Impressoes.saidasDosLotes(Storage.getRegistros()).get(id)) {
      UI.flash("Deste lote já saíram vendas. Desfaça as vendas antes.");
      return;
    }
    Storage.salvarItem("registros", id, { desfeitoEm: UI.isoLocal(new Date()) });
    UI.recarregarDados(["registros"]);
    UI.flash(reg.origemId ? "Desfeito. As peças voltaram para as prontas." : "Desfeito. O filamento voltou para o rolo.", "Valer de novo", () => refazer(id));
  }

  function refazer(id) {
    Storage.salvarItem("registros", id, { desfeitoEm: undefined });
    UI.recarregarDados(["registros"]);
    UI.flash("O registro voltou a valer.");
  }

  /** A venda avulsa foi paga por inteiro. */
  function recebi(id) {
    const antes = Storage.getRegistros().find((r) => r.id === id);
    if (!antes) return;
    const gravar = (dados) => { Storage.salvarItem("registros", id, dados); UI.recarregarDados(["registros"]); };
    gravar({ statusPagamento: "pago", valorRecebido: undefined });
    UI.flash("Marcado como pago.", "Desfazer", () => gravar({ statusPagamento: antes.statusPagamento, valorRecebido: antes.valorRecebido }));
  }

  /** Abre o registro para editar. Venda de pedido se mexe no pedido. */
  function abrirPorCodigo(id) {
    const reg = registros.find((r) => r.id === id);
    if (!reg) return;
    if (reg.pedidoId && reg.origemId) UI.Pedido.abrir(reg.pedidoId);
    else abrir(reg);
  }

  // --------------------------------------------------------------- Eventos

  function bind() {
    $("btnAddVenda").addEventListener("click", () => abrir(null));
    $("formVenda").addEventListener("submit", salvar);
    $("vendaTipo").addEventListener("change", () => {
      // Peça que estava guardada e foi vendida: o preço do produto já entra.
      const p = UI.Produtos.produto($("vendaProduto").value);
      if ($("vendaTipo").value === "venda" && p && !parseFloat($("vendaPreco").value)) sugerirPreco(p);
      aplicarTipo();
      previa();
    });

    $("vendaStatus").addEventListener("change", () => { aplicarTipo(); previa(); });
    ["vendaProduto", "vendaQtd", "vendaCusto", "vendaPreco", "vendaRecebido"].forEach((id) => {
      $(id).addEventListener("input", previa);
    });

    // Linhas de filamento: adicionar, remover e recalcular a prévia.
    $("btnAddFilamentoVenda").addEventListener("click", () => {
      linhaFilamento(UI.Rolos.primeiroId(), 0);
      previa();
    });
    $("vendaFilamentos").addEventListener("input", (e) => {
      if (e.target.matches(".vf-peso")) pesoDigitado = true;
      previa();
    });
    $("vendaFilamentos").addEventListener("change", previa);
    $("vendaFilamentos").addEventListener("click", (e) => {
      if (!e.target.closest(".vf-remover")) return;
      if ($("vendaFilamentos").querySelectorAll(".venda-filamento").length <= 1) {
        alert("A impressão precisa ter ao menos um filamento.");
        return;
      }
      e.target.closest(".venda-filamento").remove();
      previa();
    });

    // Escolher o produto traz o que já se sabe dele: custo de produção,
    // peso por peça e, se existir, o preço de venda cadastrado.
    $("vendaProduto").addEventListener("change", () => {
      const p = UI.Produtos.produto($("vendaProduto").value);
      aplicarGuardarPreco();
      fotoDoProduto();
      if (!p) return;

      const custo = UI.Produtos.custoMedio(p);
      if (custo) $("vendaCusto").value = custo.toFixed(2);
      // Rolos e gramas do produto entram no lugar dos que estavam ali, a não
      // ser que você já tenha digitado um peso.
      const receita = Impressoes.receita(p, registros);
      if (receita.length && !pesoDigitado) montarFilamentos(receita.map((f) => ({ ...f, roloId: f.roloId || UI.Rolos.primeiroId() })));
      sugerirPreco(p);
      previa();
    });

    // O preço do cadastro; sem ele, a sugestão da calculadora, para confirmar ou trocar.
    function sugerirPreco(p) {
      if (p.precoPadrao) $("vendaPreco").value = p.precoPadrao;
      else if (p.precoSugerido) $("vendaPreco").value = p.precoSugerido.toFixed(2);
    }

    $("filtroVendas").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip[data-filtro]");
      if (!chip) return;
      filtro = chip.dataset.filtro;
      $("filtroVendas").querySelectorAll(".chip").forEach((c) => c.classList.toggle("is-active", c === chip));
      render();
    });

    $("corpoVendas").addEventListener("click", (e) => {
      const linha = e.target.closest("tr");
      if (!linha) return;
      const reg = registros.find((r) => r.id === linha.dataset.id);
      if (!reg) return;

      if (e.target.closest(".venda-editar")) abrirPorCodigo(reg.id);
      if (e.target.closest(".venda-vendi")) UI.Vender.abrir(reg.id);

      if (e.target.closest(".venda-desfazer")) desfazer(reg.id);
      if (e.target.closest(".venda-refazer")) refazer(reg.id);

      if (e.target.closest(".venda-excluir")) {
        if (!confirm("Excluir este registro de vez? Ele some também do histórico do rolo.")) return;
        Storage.removerItem("registros", reg.id);
        UI.recarregarDados(["registros"]);
      }
    });

    document.querySelectorAll("[data-fechar]").forEach((b) => {
      b.addEventListener("click", () => b.closest("dialog").close());
    });
  }

  function atualizar() { render(); }

  return { load, bind, atualizarListas, registros: lista, atualizar, abrir: abrirPorCodigo, recebi, desfazer };
})();
