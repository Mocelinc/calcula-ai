/* =========================================================================
   Calcula.AI — produtos/tela.js
   Tela Produtos: o que você imprime, com preço de venda e custo médio.
   O custo médio é calculado pelas impressões já registradas, então ele
   acompanha a realidade em vez de ficar preso ao que foi digitado uma vez.
   Cada produto pode ter uma foto: o navegador reduz para 600 px e WebP
   antes de guardar (Storage.fotos), e o produto leva só o fotoId.
   Público: UI.Produtos.{ load, bind, lista, produto, opcoesHtml, salvarDaCalculadora,
                          salvarDoCalculo, definirPreco, atualizar, custoMedio, miniaturaHtml, hidratarFotos }
   ========================================================================= */

UI.Produtos = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;

  let produtos = [];
  let editando = null;
  /** O que fazer com a foto ao salvar: null = nada, Blob = trocar, "remover". */
  let fotoPendente = null;

  function load() {
    produtos = Storage.getProdutos();
    render();
  }

  function lista() { return produtos; }
  function produto(id) { return produtos.find((p) => p.id === id); }

  function custoMedio(p) {
    return Impressoes.custoDoProduto(p, Storage.getRegistros(), UI.Rolos.lista());
  }

  // --------------------------------------------------------------- Desenho

  function render() {
    const corpo = $("corpoProdutos");
    const vazio = $("vazioProdutos");
    if (!corpo) return;

    vazio.hidden = produtos.length > 0;
    corpo.innerHTML = produtos.map((p) => {
      const custo = custoMedio(p);
      const preco = Number(p.precoPadrao) || 0;
      const margem = Contas.margem(preco, preco - custo);
      const classeMargem = preco <= 0 ? "" : margem < 20 ? "ruim" : margem < 50 ? "media" : "boa";
      return `
        <tr data-id="${p.id}">
          <td>
            <div class="celula-produto">
              ${miniaturaHtml(p, true)}
              <div>
                <strong>${escapeHtml(p.nome)}</strong>
                ${p.obs ? `<span class="sub">${escapeHtml(p.obs)}</span>` : ""}
                <button type="button" class="btn btn-secondary btn-sm prod-imprimi so-celular">Imprimi</button>
              </div>
            </div>
          </td>
          <td><span class="selo selo-${p.categoria === "venda" ? "venda" : "pessoal"}">${p.categoria === "venda" ? "Venda" : "Uso pessoal"}</span></td>
          <td class="num">${preco > 0
            ? Formato.moeda(preco)
            : p.precoSugerido
              ? `<span class="sugerido">a definir<span class="sub">sugestão ${Formato.moeda(p.precoSugerido)}</span></span>`
              : "a definir"}</td>
          <td class="num">${custo > 0 ? Formato.moeda(custo) : "—"}</td>
          <td class="num ${classeMargem}">${preco > 0 ? Formato.pct(margem) : "—"}</td>
          <td>${p.ativo === false ? "Não" : "Sim"}</td>
          <td class="acoes">
            <button type="button" class="btn btn-secondary btn-sm prod-imprimi so-pc">Imprimi</button>
            <button type="button" class="btn btn-icon btn-ghost prod-editar" title="Editar" aria-label="Editar produto">${UI.icone("editar")}</button>
            <button type="button" class="btn btn-icon btn-ghost btn-danger prod-excluir" title="Excluir" aria-label="Excluir produto">${UI.icone("excluir")}</button>
          </td>
        </tr>`;
    }).join("");
    hidratarFotos(corpo);
  }

  // ---------------------------------------------------------------- Fotos

  /**
   * Miniatura para tabelas e listas. Sai na hora com o endereço que já
   * estiver pronto; hidratarFotos() completa as que ainda faltam.
   * @param {boolean} comIcone sem foto, mostra o ícone (Produtos) ou só o espaço (Vendas)
   */
  function miniaturaHtml(p, comIcone = false) {
    if (p && p.fotoId) {
      const pronta = Storage.fotos.urlPronta(p.fotoId);
      return `<button type="button" class="miniatura" data-foto="${escapeHtml(p.fotoId)}" data-nome="${escapeHtml(p.nome)}" title="Ver foto" aria-label="Ver foto de ${escapeHtml(p.nome)}">` +
             `<img alt=""${pronta ? ` src="${pronta}"` : ""} /></button>`;
    }
    return `<span class="miniatura vazia" aria-hidden="true">${comIcone ? UI.icone("foto") : ""}</span>`;
  }

  async function hidratarFotos(raiz) {
    const faltam = [...raiz.querySelectorAll(".miniatura[data-foto] img:not([src])")];
    for (const img of faltam) {
      const id = img.parentElement.dataset.foto;
      const u = await Storage.fotos.url(id).catch(() => "");
      if (u) img.src = u;
      else img.parentElement.classList.add("sem-foto");
    }
  }

  /** Abre a foto grande ao clicar numa miniatura, em qualquer tela. */
  async function verFoto(botao) {
    const u = await Storage.fotos.url(botao.dataset.foto).catch(() => "");
    if (!u) { UI.flash("Esta foto ainda não chegou neste aparelho."); return; }
    $("fotoGrande").src = u;
    $("fotoGrande").alt = `Foto de ${botao.dataset.nome || "produto"}`;
    $("tituloFoto").textContent = botao.dataset.nome || "Foto do produto";
    $("dlgFoto").showModal();
  }

  /**
   * Reduz a foto para no máximo 600 px no lado maior e converte para WebP
   * (ou JPEG, onde o navegador não gera WebP). Uma foto de celular de
   * ~3 MB vira algo entre 30 e 60 KB.
   */
  async function prepararFoto(arquivo) {
    const LADO = 600;
    const bitmap = await createImageBitmap(arquivo);
    const escala = Math.min(1, LADO / Math.max(bitmap.width, bitmap.height));
    const tela = document.createElement("canvas");
    tela.width = Math.round(bitmap.width * escala);
    tela.height = Math.round(bitmap.height * escala);
    tela.getContext("2d").drawImage(bitmap, 0, 0, tela.width, tela.height);
    bitmap.close && bitmap.close();
    const gerar = (tipo, q) => new Promise((ok) => tela.toBlob(ok, tipo, q));
    let blob = await gerar("image/webp", 0.8);
    if (!blob || blob.type !== "image/webp") blob = await gerar("image/jpeg", 0.85);
    return blob;
  }

  function mostrarPrevia(url) {
    const tem = Boolean(url);
    $("fotoPrevia").hidden = !tem;
    $("fotoVazia").hidden = tem;
    $("btnRemoverFoto").hidden = !tem;
    $("btnEscolherFoto").textContent = tem ? "Trocar foto" : "Escolher foto";
    if (tem) $("fotoPrevia").src = url;
    else $("fotoPrevia").removeAttribute("src");
  }

  async function receberArquivo(arquivo) {
    if (!arquivo) return;
    if (!/^image\//.test(arquivo.type)) {
      $("fotoHint").textContent = "Esse arquivo não é uma imagem. Use JPG, PNG ou WebP.";
      return;
    }
    $("fotoHint").textContent = "Preparando a foto…";
    try {
      const blob = await prepararFoto(arquivo);
      fotoPendente = blob;
      mostrarPrevia(URL.createObjectURL(blob));
      $("fotoHint").textContent = `Reduzida para 600 px (${Math.max(1, Math.round(blob.size / 1024))} KB). Salve o produto para guardar.`;
    } catch (err) {
      $("fotoHint").textContent = "Não consegui abrir essa imagem. Tente outra, em JPG ou PNG.";
    }
  }

  /**
   * Guarda a foto escolhida na janela.
   * @returns {Promise<string|null>} o código novo, "" se foi removida, null se não mudou
   */
  async function guardarFoto() {
    if (fotoPendente === null) return null;
    if (fotoPendente === "remover") return "";
    const novoId = Storage.uid("foto");
    await Storage.fotos.salvar(novoId, fotoPendente);
    return novoId;
  }

  function opcoesHtml(selecionado) {
    return produtos
      .filter((p) => p.ativo !== false || p.id === selecionado)
      .map((p) => `<option value="${p.id}"${p.id === selecionado ? " selected" : ""}>${escapeHtml(p.nome)}</option>`)
      .join("");
  }

  // ---------------------------------------------------------------- Janela

  function abrir(p) {
    editando = p || null;
    $("tituloProduto").textContent = p ? "Editar produto" : "Novo produto";
    $("prodNome").value = p ? p.nome : "";
    $("prodCategoria").value = p ? (p.categoria || "venda") : "venda";
    // Campo vazio quer dizer "preço ainda a definir" — a sugestão da
    // calculadora fica só como dica dentro do campo.
    $("prodPreco").value = p && p.precoPadrao ? p.precoPadrao : "";
    $("prodPreco").placeholder = p && p.precoSugerido
      ? `a definir — sugestão ${p.precoSugerido.toFixed(2)}`
      : "a definir";
    // O custo que está valendo, com centavos. Trocar aqui passa a valer no lugar da média.
    $("prodCusto").value = p ? Math.round(custoMedio(p) * 100) / 100 : 0;
    $("prodAtivo").value = p && p.ativo === false ? "nao" : "sim";
    $("prodObs").value = p ? (p.obs || "") : "";

    fotoPendente = null;
    $("fotoHint").textContent = "JPG, PNG ou WebP. Dá para arrastar o arquivo ou colar com Ctrl+V.";
    mostrarPrevia(p && p.fotoId ? Storage.fotos.urlPronta(p.fotoId) : "");
    if (p && p.fotoId && !Storage.fotos.urlPronta(p.fotoId)) {
      Storage.fotos.url(p.fotoId).then((u) => { if (editando === p && fotoPendente === null) mostrarPrevia(u); });
    }
    $("dlgProduto").showModal();
  }

  async function salvar(e) {
    e.preventDefault();
    const dados = {
      nome: $("prodNome").value.trim() || "Sem nome",
      categoria: $("prodCategoria").value,
      precoPadrao: Math.max(0, parseFloat($("prodPreco").value) || 0),
      custoMedio: Math.max(0, parseFloat($("prodCusto").value) || 0),
      ativo: $("prodAtivo").value === "sim",
      obs: $("prodObs").value.trim(),
    };

    // Custo que ninguém mexeu fica como estava: abrir e salvar não o corrige.
    const eraCusto = editando ? Math.round(custoMedio(editando) * 100) / 100 : 0;
    if (editando && dados.custoMedio === eraCusto) delete dados.custoMedio;
    else dados.custoDesde = UI.isoLocal(new Date());

    // Guarda agora qual produto é: a espera da foto dá tempo de a lista mudar.
    const antes = editando;
    const eraEdicao = Boolean(antes);
    const id = eraEdicao ? antes.id : Storage.uid("prod");
    const fotoAntiga = eraEdicao ? antes.fotoId : "";

    // A foto pode falhar sem derrubar o resto, mas o aviso tem que sobreviver
    // até o fim: é o único jeito de a pessoa saber que a foto não foi junto.
    let falhouFoto = false;
    try {
      const fotoNova = await guardarFoto();
      if (fotoNova !== null) dados.fotoId = fotoNova;
    } catch (err) {
      falhouFoto = true;
      console.warn("Calcula.AI: falha ao guardar a foto do produto", err);
    }

    Storage.salvarItem("produtos", id, dados, antes);
    // Só depois de o produto apontar para a foto nova é que a antiga pode sair.
    if (fotoAntiga && dados.fotoId !== undefined) Storage.fotos.apagar(fotoAntiga).catch(() => {});
    fotoPendente = null;
    $("dlgProduto").close();
    load();
    UI.Vendas.atualizarListas();
    UI.flash(falhouFoto
      ? "Produto salvo, mas a foto não foi guardada neste aparelho. Tente de novo pelo Editar."
      : (eraEdicao ? "Produto atualizado." : "Produto cadastrado."));
    editando = null;
  }

  /**
   * Atalho da calculadora: o orçamento vira produto já com o custo de
   * produção. O preço de venda fica em branco de propósito — ele é decidido
   * na hora de vender, e o valor sugerido fica guardado só como referência.
   */
  function salvarDaCalculadora({ nome, custoUnitario, pesoG, precoSugerido }) {
    const id = Storage.uid("prod");
    Storage.salvarItem("produtos", id, {
      nome: nome || "Peça sem nome",
      categoria: "venda",
      precoPadrao: 0,
      precoSugerido: Math.max(0, precoSugerido || 0),
      custoMedio: Math.max(0, custoUnitario || 0),
      pesoG: Math.max(0, pesoG || 0),
      ativo: true,
      obs: "",
    });
    load();
    UI.Vendas.atualizarListas();
    return produto(id);
  }

  /**
   * Números que vieram de uma peça fatiada. Produto que já existe mantém nome,
   * preço e observação: só tempo, peso e custo mudam.
   */
  function salvarDoCalculo(id, nome, numeros) {
    numeros = { ...numeros, custoDesde: UI.isoLocal(new Date()) };
    Storage.salvarItem("produtos", id, produto(id)
      ? numeros
      : { nome, categoria: "venda", precoPadrao: 0, ativo: true, obs: "", ...numeros });
    load();
    UI.Vendas.atualizarListas();
  }

  /** Usado quando o preço é definido na venda e você manda guardar. */
  function definirPreco(id, preco) {
    if (!produto(id)) return;
    Storage.salvarItem("produtos", id, { precoPadrao: Math.max(0, preco || 0) });
    load();
  }

  // --------------------------------------------------------------- Eventos

  function bind() {
    $("btnAddProduto").addEventListener("click", () => abrir(null));
    $("formProduto").addEventListener("submit", salvar);

    // Foto: clicar, arrastar ou colar.
    const escolher = () => $("fotoArquivo").click();
    $("fotoAlvo").addEventListener("click", escolher);
    $("btnEscolherFoto").addEventListener("click", escolher);
    $("fotoArquivo").addEventListener("change", (e) => {
      receberArquivo(e.target.files[0]);
      e.target.value = "";
    });
    $("btnRemoverFoto").addEventListener("click", () => {
      fotoPendente = "remover";
      mostrarPrevia("");
      $("fotoHint").textContent = "A foto sai quando você salvar o produto.";
    });
    const alvo = $("fotoAlvo");
    ["dragenter", "dragover"].forEach((t) => alvo.addEventListener(t, (e) => {
      e.preventDefault();
      alvo.classList.add("is-arrastando");
    }));
    ["dragleave", "drop"].forEach((t) => alvo.addEventListener(t, () => alvo.classList.remove("is-arrastando")));
    alvo.addEventListener("drop", (e) => {
      e.preventDefault();
      receberArquivo(e.dataTransfer.files[0]);
    });
    $("dlgProduto").addEventListener("paste", (e) => {
      const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((i) => i.type.startsWith("image/"));
      if (!item) return;
      e.preventDefault();
      receberArquivo(item.getAsFile());
    });

    // Miniatura em qualquer tabela abre a foto grande.
    document.addEventListener("click", (e) => {
      const mini = e.target.closest(".miniatura[data-foto]");
      if (mini) verFoto(mini);
    });

    $("corpoProdutos").addEventListener("click", (e) => {
      const linha = e.target.closest("tr");
      if (!linha) return;
      const p = produto(linha.dataset.id);
      if (!p) return;

      if (e.target.closest(".prod-editar")) abrir(p);
      if (e.target.closest(".prod-imprimi")) UI.Imprimi.abrir(p);

      if (e.target.closest(".prod-excluir")) {
        const usos = Storage.getRegistros().filter((r) => r.produtoId === p.id).length;
        const aviso = usos
          ? `"${p.nome}" aparece em ${usos} registro${usos === 1 ? "" : "s"}. Os registros continuam, mas sem o produto. Excluir?`
          : `Excluir "${p.nome}"?`;
        if (!confirm(aviso)) return;
        Storage.removerItem("produtos", p.id);
        if (p.fotoId) Storage.fotos.apagar(p.fotoId).catch(() => {});
        load();
        UI.Vendas.atualizarListas();
      }
    });
  }

  function atualizar() { render(); }

  return { load, bind, lista, produto, opcoesHtml, salvarDaCalculadora, salvarDoCalculo, definirPreco, atualizar, custoMedio,
           miniaturaHtml, hidratarFotos };
})();
