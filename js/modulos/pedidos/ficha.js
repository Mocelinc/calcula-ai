/* =========================================================================
   Calcula.AI — pedidos/ficha.js
   As janelas de um pedido: criar e editar, acompanhar, receber, entregar e
   copiar o orçamento. Nada aqui baixa filamento: quem faz isso é o "Imprimi".
   Entregar cria as vendas; receber cria um pagamento. Os dois se desfazem.
   Público: UI.Pedido.{ bind, editar, abrir, atualizar, aprovar, receber, entregar, imprimir }
   ========================================================================= */

UI.Pedido = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const moeda = Formato.moeda;
  const hoje = () => UI.isoLocal(new Date());

  let aberto = null;       // código do pedido na janela de acompanhar
  let editando = null;     // o pedido como estava quando a edição abriu
  let codigo = "";         // código do que vai ser gravado: dois toques gravam um só
  let alvo = null;         // pedido das janelas de receber e entregar

  const estado = (id) => UI.Pedidos.estados().get(id);

  /** Grava e redesenha. Se o navegador recusar, avisa em vez de dizer que salvou. */
  function gravou(...respostas) {
    if (respostas.includes(false)) {
      UI.flash("Este navegador não conseguiu guardar. Libere espaço e tente de novo.");
      return false;
    }
    UI.recarregarDados(["pedidos"]);
    return true;
  }

  // ----------------------------------------------------------- Criar e editar

  function linhaDeItem(item) {
    const div = document.createElement("div");
    div.className = "ped-item";
    div.dataset.id = item.id || Storage.uid("item");
    // O que veio da calculadora viaja junto, para o "Imprimi" já saber as gramas.
    div.dataset.extras = JSON.stringify(Object.fromEntries(["custoUnit", "pesoG", "tempoMin", "filamentos"].filter((k) => item[k]).map((k) => [k, item[k]])));
    const livre = Boolean(item.nome) && !item.produtoId;
    const sumiu = item.produtoId && !UI.Produtos.produto(item.produtoId)
      ? `<option value="${escapeHtml(item.produtoId)}" selected>${escapeHtml(item.nome)} (excluído)</option>` : "";
    div.innerHTML = `
      <select class="ped-produto" aria-label="Peça">
        <option value="">Escolha a peça…</option>
        <option value="outra"${livre ? " selected" : ""}>Outra, sem cadastro</option>
        ${sumiu}${UI.Produtos.opcoesHtml(item.produtoId)}
      </select>
      <button type="button" class="btn btn-icon btn-ghost ped-tirar" title="Tirar esta peça" aria-label="Tirar esta peça">${UI.icone("fechar")}</button>
      <input type="text" class="ped-nome" placeholder="Nome da peça" aria-label="Nome da peça" value="${escapeHtml(livre ? item.nome : "")}"${livre ? "" : " hidden"} />
      <label>Quantas<input type="number" class="ped-qtd" min="1" step="1" inputmode="numeric" value="${item.qtd || 1}" /></label>
      <label>Preço de cada (R$)<input type="number" class="ped-preco" min="0" step="0.01" inputmode="decimal" value="${item.precoUnit === undefined ? "" : item.precoUnit}" /></label>
      <label class="ped-detalhe-rotulo">Detalhe <span class="opcional">(opcional)</span><input type="text" class="ped-detalhe" placeholder="cor, nome gravado…" value="${escapeHtml(item.detalhe || "")}" /></label>`;
    $("pedItens").appendChild(div);
  }

  const linhas = () => [...$("pedItens").children];

  function lerItens() {
    return linhas().map((d) => {
      const escolha = d.querySelector(".ped-produto").value;
      const antigo = ((editando && editando.itens) || []).find((i) => i.id === d.dataset.id);
      const p = escolha && escolha !== "outra" ? UI.Produtos.produto(escolha) : null;
      const nome = escolha === "outra" ? d.querySelector(".ped-nome").value.trim() : p ? p.nome : antigo && antigo.produtoId === escolha ? antigo.nome : "";
      const detalhe = d.querySelector(".ped-detalhe").value.trim();
      return {
        id: d.dataset.id, produtoId: escolha === "outra" ? "" : escolha, nome,
        qtd: Math.max(1, Math.round(Contas.num(d.querySelector(".ped-qtd").value))),
        precoUnit: Math.max(0, Contas.num(d.querySelector(".ped-preco").value)),
        ...(detalhe ? { detalhe } : {}),
        ...(escolha === "outra" ? JSON.parse(d.dataset.extras) : {}),
      };
    }).filter((i) => i.nome);
  }

  /** @param {object|null} pedido @param {Array} [itens] peças já preenchidas, vindas da calculadora */
  function editar(pedido, itens) {
    editando = pedido || null;
    codigo = pedido ? pedido.id : Storage.uid("ped");
    $("tituloPedido").textContent = pedido ? "Editar pedido" : "Novo pedido";
    $("pedCliente").value = pedido ? pedido.cliente || "" : "";
    $("pedPrazo").value = pedido ? pedido.prazo || "" : "";
    $("pedCombinado").value = pedido && pedido.valorCombinado !== undefined ? pedido.valorCombinado : "";
    // Novo pedido já vem com a forma de pagamento do último.
    $("pedPagamento").value = pedido ? pedido.formaPagamento || "" : Storage.getNegocio().formaPagamento || "";
    $("pedObs").value = pedido ? pedido.obs || "" : "";
    $("pedItens").innerHTML = "";
    ((pedido && pedido.itens) || itens || [{}]).forEach(linhaDeItem);
    $("btnPedidoOrcamento").hidden = Boolean(pedido);
    $("btnPedidoAprovado").textContent = pedido ? "Salvar" : "Já está aprovado";
    conferir();
    $("dlgPedido").showModal();
  }

  function conferir() {
    linhas().forEach((d) => { d.querySelector(".ped-tirar").hidden = linhas().length < 2; });
    const itens = lerItens();
    const combinado = $("pedCombinado").value;
    const p = { itens, valorCombinado: combinado === "" ? undefined : Math.max(0, Contas.num(combinado)) };
    $("previaPedido").textContent = !itens.length ? "Escolha pelo menos uma peça."
      : `${Formato.plural(itens.reduce((s, i) => s + i.qtd, 0), "peça")} · total ${moeda(Pedidos.total(p))}` +
        (Pedidos.total(p) !== Pedidos.soma(p) ? ` (os itens somam ${moeda(Pedidos.soma(p))})` : "");
    return p;
  }

  /** Linha com preço ou detalhe, mas sem a peça: sumiria do pedido sem ninguém ver. */
  function linhaSemPeca() {
    return linhas().find((d) => {
      const campo = d.querySelector(".ped-produto");
      const semNome = campo.value === "outra" ? !d.querySelector(".ped-nome").value.trim() : !campo.value;
      return semNome && (campo.value === "outra" || d.querySelector(".ped-preco").value || d.querySelector(".ped-detalhe").value.trim());
    });
  }

  function salvar(situacao) {
    const p = conferir();
    const vazia = linhaSemPeca();
    if (vazia) {
      const campo = vazia.querySelector(".ped-produto");
      (campo.value === "outra" ? vazia.querySelector(".ped-nome") : campo).focus();
      UI.flash("Falta dizer qual é a peça desta linha.");
      return;
    }
    if (!p.itens.length) { UI.flash("Escolha pelo menos uma peça."); return; }
    if (editando) {
      const e = estado(editando.id);
      const errado = e && e.itens.find((i) => i.entregues > 0 && (p.itens.find((n) => n.id === i.item.id) || { qtd: 0 }).qtd < i.entregues);
      if (errado) { UI.flash(`Você já entregou ${errado.entregues} de ${errado.item.nome}. A quantidade não pode ser menor que isso.`); return; }
    }
    const nome = $("pedCliente").value.trim();
    const dados = {
      cliente: nome, clienteId: UI.Clientes.codigoDe(nome), prazo: $("pedPrazo").value, itens: p.itens,
      valorCombinado: p.valorCombinado, formaPagamento: $("pedPagamento").value.trim(), obs: $("pedObs").value.trim(),
      ...(editando ? {} : { situacao, criadoEm: new Date().toISOString(), ...(situacao === "aprovado" ? { aprovadoEm: hoje() } : {}) }),
    };
    const id = codigo;
    const novo = !editando;
    const respostas = [Storage.salvarItem("pedidos", id, dados, editando)];
    // Trocar o preço aqui é a própria pessoa mudando: a venda já entregue acompanha.
    const gravado = Storage.getPedidos().find((x) => x.id === id);
    if (gravado) Pedidos.vendasParaAcertar(gravado, Storage.getRegistros()).forEach((v) => respostas.push(Storage.salvarItem("registros", v.id, { precoUnit: v.precoUnit })));
    if (dados.formaPagamento !== (Storage.getNegocio().formaPagamento || "")) Storage.saveNegocio({ formaPagamento: dados.formaPagamento });
    if (!gravou(...respostas)) return;
    $("dlgPedido").close();
    editando = null;
    if (novo && situacao === "orcamento") orcamento(id);
    else UI.flash(novo ? "Pedido salvo. O que falta imprimir já está na fila." : "Pedido salvo.");
  }

  // --------------------------------------------------------------- Acompanhar

  function abrir(id) {
    if (!estado(id)) { UI.flash("Este pedido não existe mais neste aparelho."); return; }
    aberto = id;
    desenhar();
    if (!$("dlgFichaPedido").open) $("dlgFichaPedido").showModal();
  }

  function atualizar() {
    if (!$("dlgFichaPedido").open) return;
    if (estado(aberto)) desenhar(); else $("dlgFichaPedido").close();
  }

  function desenhar() {
    const e = estado(aberto), p = e.pedido;
    const ativo = Pedidos.emAberto(e);
    $("tituloFichaPedido").textContent = p.cliente || "Sem nome";
    $("fichaPedidoSobre").innerHTML = `${UI.Pedidos.seloHtml(e)} ${UI.Pedidos.prazoTexto(p, ["entregue", "cancelado"].includes(e.situacao))}`;
    $("fichaPedidoObs").textContent = p.obs || "";
    $("fichaPedidoObs").hidden = !p.obs;
    $("fichaPedidoItens").innerHTML = e.itens.map((i) => {
      const situacao = [
        i.entregues ? `${i.entregues} de ${i.qtd} entregue${i.entregues === 1 ? "" : "s"}` : "",
        ativo && i.prontas ? `${Formato.plural(i.prontas, "pronta")}${i.doEstoque ? `, ${i.doEstoque} do estoque` : ""}` : "",
        ativo && i.falta ? `falta imprimir ${i.falta}` : "",
      ].filter(Boolean).join(" · ");
      return `
        <li data-item="${i.item.id}">
          <span><strong>${i.qtd}x ${escapeHtml(i.item.nome)}</strong>${i.item.detalhe ? ` <small class="na-linha">${escapeHtml(i.item.detalhe)}</small>` : ""}
            <small>${moeda(Contas.num(i.item.precoUnit) * i.qtd)}${situacao ? ` · ${situacao}` : ""}</small></span>
          ${ativo && i.falta ? '<button type="button" class="btn btn-secondary btn-sm ficha-imprimi">Imprimi</button>' : ""}
        </li>`;
    }).join("");

    const cancelado = e.situacao === "cancelado", orcamento = e.situacao === "orcamento";
    const entregues = Storage.getRegistros().filter((r) => r.pedidoId === p.id && r.tipo === "venda" && Impressoes.vale(r));
    const lucro = entregues.reduce((s, r) => s + Impressoes.totaisDoRegistro(r, UI.Rolos.lista()).lucro, 0);
    $("fichaPedidoConta").innerHTML = [
      ["Total", moeda(e.total)],
      ["Recebido", moeda(e.recebido)],
      ...(cancelado || orcamento ? [] : [e.aMais ? ["Recebeu a mais", moeda(e.aMais), "ruim"] : ["Falta receber", moeda(e.receber), e.receber ? "" : "boa"]]),
      ...(entregues.length ? [["Lucro do que foi entregue", moeda(lucro), lucro < 0 ? "ruim" : "boa"]] : []),
    ].map(([r, v, cor = ""]) => `<li><span>${r}</span><span class="num ${cor}">${v}</span></li>`).join("");

    const pagos = Storage.getPagamentos().filter((x) => x.pedidoId === p.id).sort((a, b) => (a.data < b.data ? -1 : 1));
    $("fichaPedidoPagamentos").innerHTML = pagos.map((x) => `
      <li class="${x.desfeitoEm ? "riscado" : ""}" data-pagamento="${x.id}">
        <span>${x.desfeitoEm ? "Desfeito: " : ""}${moeda(Contas.num(x.valor))}<small>${[Formato.diaMesAno(x.data), escapeHtml(x.forma || "")].filter(Boolean).join(" · ")}</small></span>
        ${x.desfeitoEm ? "" : '<button type="button" class="btn btn-ghost btn-sm ficha-desfazer-pg">Desfazer</button>'}
      </li>`).join("");
    $("fichaPedidoPagamentosBloco").hidden = !pagos.length;

    $("btnPedAprovar").hidden = !orcamento && !cancelado;
    $("btnPedAprovar").textContent = cancelado ? "Reabrir" : "Aprovou";
    $("btnPedEntregar").hidden = !ativo || !e.itens.some((i) => i.prontas);
    $("btnPedReceber").hidden = cancelado || !(e.receber > 0);
    $("btnPedReceber").textContent = orcamento ? "Recebi um sinal" : "Recebi";
    $("btnPedComecei").hidden = e.situacao !== "aprovado" || !e.itens.some((i) => i.falta);
    $("btnPedCriar").hidden = !ativo || !nomesACriar(e).length;
    $("btnPedCancelar").hidden = !ativo && !orcamento;
    $("btnPedCancelar").textContent = orcamento ? "Não fechou" : "Cancelar pedido";
    $("btnPedCopiar").textContent = orcamento ? "Ver o texto do orçamento" : "Ver o texto";
    $("btnPedEditar").hidden = cancelado;
  }

  /** O que falta imprimir e tem detalhe escrito. A mesma peça repetida usa o mesmo arquivo. */
  function nomesACriar(e) { return e.itens.filter((i) => i.falta > 0 && i.item.detalhe).map((i) => i.item.detalhe); }

  function mudar(id, dados, mensagem, desfazer) {
    if (!gravou(Storage.salvarItem("pedidos", id, dados))) return;
    UI.flash(mensagem, desfazer ? "Desfazer" : undefined, desfazer && (() => gravou(Storage.salvarItem("pedidos", id, desfazer))));
  }

  function aprovar(id) {
    const p = estado(id).pedido;
    mudar(id, { situacao: "aprovado", aprovadoEm: hoje(), canceladoEm: undefined }, "Pedido aprovado. O que falta imprimir já está na fila.",
      { situacao: p.situacao, aprovadoEm: p.aprovadoEm, canceladoEm: p.canceladoEm });
  }

  function cancelar(id) {
    const e = estado(id);
    // Nada some: peça pronta continua no estoque e o dinheiro recebido continua anotado.
    const avisos = [
      e.itens.some((i) => i.prontas - i.doEstoque > 0) ? "As peças já impressas ficam em Vendas, como ainda não vendidas." : "",
      e.itens.some((i) => i.entregues) ? "O que já foi entregue continua como venda." : "",
      e.recebido ? `Você já recebeu ${moeda(e.recebido)}: combine a devolução com o cliente.` : "",
    ].filter(Boolean);
    if (avisos.length && !confirm(`Cancelar este pedido?\n\n${avisos.join("\n")}`)) return;
    mudar(id, { situacao: "cancelado", canceladoEm: hoje() }, e.situacao === "orcamento" ? "Orçamento guardado em Cancelados." : "Pedido cancelado.",
      { situacao: e.pedido.situacao, canceladoEm: e.pedido.canceladoEm });
  }

  /** Abre o "Imprimi" já com a peça, a quantidade que falta e o pedido. */
  function imprimir(id, itemId) {
    const e = estado(id);
    const i = e && e.itens.find((x) => x.item.id === itemId);
    if (!i) return;
    const p = UI.Produtos.produto(i.item.produtoId) || {
      id: i.item.produtoId || "", nome: i.item.nome, categoria: "venda", custoMedio: i.item.custoUnit || 0,
      pesoG: i.item.pesoG || 0, filamentos: i.item.filamentos, tempoMin: i.item.tempoMin || 0,
    };
    UI.Imprimi.abrir(p, { pedidoId: id, itemId, detalhe: i.item.detalhe || "", pecas: Math.max(1, i.falta), para: e.pedido.cliente || "sem nome" });
  }

  // ----------------------------------------------------------------- Receber

  function receber(id) {
    const e = estado(id);
    alvo = e;
    codigo = Storage.uid("pag");
    $("receberDe").textContent = `${e.pedido.cliente || "Sem nome"} · total ${moeda(e.total)}${e.recebido ? ` · já recebeu ${moeda(e.recebido)}` : ""}`;
    $("receberValor").value = e.receber.toFixed(2);
    $("receberData").value = hoje();
    $("receberForma").value = "";
    previaReceber();
    $("dlgReceber").showModal();
  }

  function previaReceber() {
    const v = Contas.num($("receberValor").value);
    const resta = Math.round((alvo.receber - v) * 100) / 100;
    $("btnReceberSalvar").disabled = !(v > 0);
    $("previaReceber").textContent = !(v > 0) ? "Digite quanto entrou." : resta > 0 ? `Vai faltar ${moeda(resta)}.` : resta < 0 ? `São ${moeda(-resta)} a mais do que o combinado.` : "Fica tudo pago.";
  }

  function pagamento(id, valor, data, forma) {
    return Storage.salvarItem("pagamentos", id, { pedidoId: alvo.pedido.id, valor: Math.round(valor * 100) / 100, data, ...(forma ? { forma } : {}) });
  }
  function desfazerPagamento(id) {
    if (gravou(Storage.salvarItem("pagamentos", id, { desfeitoEm: hoje() }))) UI.flash("Pagamento desfeito.");
  }

  function salvarRecebimento(ev) {
    ev.preventDefault();
    if ($("btnReceberSalvar").disabled) return;
    const id = codigo;
    if (!gravou(pagamento(id, Contas.num($("receberValor").value), $("receberData").value || hoje(), $("receberForma").value))) return;
    $("dlgReceber").close();
    UI.flash("Pagamento anotado.", "Desfazer", () => desfazerPagamento(id));
  }

  // ---------------------------------------------------------------- Entregar

  function entregar(id) {
    alvo = estado(id);
    codigo = Storage.uid("pag");
    $("entregarPara").textContent = alvo.pedido.cliente || "Sem nome";
    $("entregarItens").innerHTML = alvo.itens.filter((i) => i.prontas).map((i) => `
      <label class="ent-item" data-item="${i.item.id}">
        <span>${escapeHtml(i.item.nome)}${i.item.detalhe ? ` <small>${escapeHtml(i.item.detalhe)}</small>` : ""}<small>${Formato.plural(i.prontas, "pronta")}${i.doEstoque ? `, ${i.doEstoque} do estoque` : ""}</small></span>
        <input type="number" min="0" max="${i.prontas}" step="1" inputmode="numeric" value="${i.prontas}" aria-label="Quantas de ${escapeHtml(i.item.nome)}" />
      </label>`).join("");
    $("entregarPago").checked = false;
    $("entregarPagoCampo").hidden = !(alvo.receber > 0);
    $("entregarPagoTexto").textContent = `Já me pagaram o que faltava (${moeda(alvo.receber)})`;
    previaEntregar();
    $("dlgEntregar").showModal();
  }

  const quantas = () => Object.fromEntries([...$("entregarItens").children].map((d) => [d.dataset.item, Contas.num(d.querySelector("input").value)]));

  function previaEntregar() {
    const vendas = Pedidos.vendasDaEntrega(alvo, quantas(), hoje(), UI.Rolos.lista());
    const n = vendas.reduce((s, v) => s + v.dados.qtd, 0);
    const resta = alvo.itens.reduce((s, i) => s + i.qtd - i.entregues, 0) - n;
    const valor = vendas.reduce((s, v) => s + v.dados.qtd * v.dados.precoUnit, 0);
    $("btnEntregarSalvar").disabled = !n;
    $("previaEntregar").textContent = !n ? "Escolha quantas peças vai entregar."
      : `Entram ${moeda(valor)} em vendas.${resta ? ` Ficam ${Formato.plural(resta, "peça")} para depois, e o pedido continua aberto.` : ""}`;
    return vendas;
  }

  function salvarEntrega(ev) {
    ev.preventDefault();
    if ($("btnEntregarSalvar").disabled) return;
    const vendas = previaEntregar().map((v) => ({ id: v.id || Storage.uid("ent"), dados: v.dados }));
    const pg = $("entregarPago").checked && alvo.receber > 0 ? codigo : "";
    // desfeitoEm vai vazio: entregar de novo o que foi desfeito vale outra vez.
    const respostas = vendas.map((v) => Storage.salvarItem("registros", v.id, { ...v.dados, desfeitoEm: undefined }));
    if (pg) respostas.push(pagamento(pg, alvo.receber, hoje(), ""));
    if (!gravou(...respostas)) return;
    $("dlgEntregar").close();
    UI.flash("Entregue. A venda entrou nas contas.", "Desfazer", () => {
      const r = vendas.map((v) => Storage.salvarItem("registros", v.id, { desfeitoEm: hoje() }));
      if (pg) r.push(Storage.salvarItem("pagamentos", pg, { desfeitoEm: hoje() }));
      if (gravou(...r)) UI.flash("Entrega desfeita. As peças voltaram para as prontas.");
    });
  }

  // --------------------------------------------------------------- Orçamento

  function orcamento(id) {
    const p = estado(id).pedido;
    $("orcamentoTexto").value = Pedidos.textoDoOrcamento(p);
    $("dlgOrcamento").showModal();
  }

  // ----------------------------------------------------------------- Eventos

  function bind() {
    $("formPedido").addEventListener("submit", (e) => {
      e.preventDefault();
      salvar(e.submitter && e.submitter.value === "orcamento" ? "orcamento" : "aprovado");
    });
    $("btnPedidoItem").addEventListener("click", () => { linhaDeItem({}); conferir(); });
    $("formPedido").addEventListener("input", conferir);
    $("pedItens").addEventListener("change", (e) => {
      if (!e.target.matches(".ped-produto")) return;
      const d = e.target.closest(".ped-item");
      const p = UI.Produtos.produto(e.target.value);
      const nome = d.querySelector(".ped-nome");
      nome.hidden = e.target.value !== "outra";
      if (!nome.hidden) nome.focus();
      // O preço do cadastro; sem ele, a sugestão. A pessoa confere e pode trocar.
      if (p) d.querySelector(".ped-preco").value = p.precoPadrao || (p.precoSugerido ? p.precoSugerido.toFixed(2) : "");
      conferir();
    });
    $("pedItens").addEventListener("click", (e) => {
      if (!e.target.closest(".ped-tirar") || linhas().length < 2) return;
      e.target.closest(".ped-item").remove();
      conferir();
    });

    const naFicha = (id, fazer) => $(id).addEventListener("click", () => fazer(aberto));
    naFicha("btnPedAprovar", aprovar);
    naFicha("btnPedEntregar", entregar);
    naFicha("btnPedReceber", receber);
    naFicha("btnPedCancelar", cancelar);
    naFicha("btnPedCopiar", orcamento);
    naFicha("btnPedCriar", (id) => { $("dlgFichaPedido").close(); UI.Criar.abrir(nomesACriar(estado(id))); });
    naFicha("btnPedEditar", (id) => editar(estado(id).pedido));
    naFicha("btnPedComecei", (id) => mudar(id, { comecouEm: hoje() }, "Marcado como imprimindo.", { comecouEm: undefined }));
    $("fichaPedidoItens").addEventListener("click", (e) => {
      if (e.target.closest(".ficha-imprimi")) imprimir(aberto, e.target.closest("li").dataset.item);
    });
    $("fichaPedidoPagamentos").addEventListener("click", (e) => {
      if (e.target.closest(".ficha-desfazer-pg")) desfazerPagamento(e.target.closest("li").dataset.pagamento);
    });

    $("formReceber").addEventListener("submit", salvarRecebimento);
    $("formReceber").addEventListener("input", previaReceber);
    $("formEntregar").addEventListener("submit", salvarEntrega);
    $("formEntregar").addEventListener("input", previaEntregar);
    $("btnOrcamentoCopiar").addEventListener("click", () => UI.copiar($("orcamentoTexto").value, "Orçamento copiado. Cole no WhatsApp do cliente.", $("orcamentoTexto")));
  }

  return { bind, editar, abrir, atualizar, aprovar, receber, entregar, imprimir };
})();
