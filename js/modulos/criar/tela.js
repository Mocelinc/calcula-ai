/* =========================================================================
   Calcula.AI — criar/tela.js
   Tela Criar: a pessoa escolhe o modelo, cola uma lista de nomes, vê cada peça
   e baixa um arquivo por nome, ou leva a lista para um pedido. Nada sai do aparelho e a lista não é guardada; só os
   limites de letra fina ficam salvos, com os outros ajustes.
   Público: UI.Criar.{ bind, abrir, atualizar }
   ========================================================================= */

UI.Criar = (() => {
  const $ = UI.$;
  const MEDIDAS = { altura: "criarAltura", larguraMax: "criarLargura", base: "criarBase", relevo: "criarRelevo", contorno: "criarContorno", furo: "criarFuro" };
  const LIMITES = { "0.2": "criarLimite02", "0.4": "criarLimite04" };

  let modelo = "nome", fonte = "reta", bico = "0.4";
  let logo = null, imagem = null;      // o contorno lido e o arquivo de onde ele veio
  let pecas = [];          // uma por nome: { nome, arquivo, forma } ou { nome, erro }
  let rodada = 0, espera = null;

  const mm = (n) => `${(Math.round(n * 100) / 100).toLocaleString("pt-BR")} mm`;
  const mm1 = (n) => (Math.round(n * 10) / 10).toLocaleString("pt-BR");
  const respirar = () => new Promise((r) => setTimeout(r));

  function limiteDo(qual) { return Criar.limite(qual, Storage.getNegocio().limiteLetraFina); }

  function medidas() {
    return Criar.medidas(Object.fromEntries(Object.entries(MEDIDAS).map(([k, id]) => [k, $(id).value])));
  }

  // --------------------------------------------------------------- Cartões

  function avisos(f) {
    const sai = [], limite = limiteDo(bico), fina = Criar.letraFina(f, limite);
    if (f.reduzida) sai.push(`Letra reduzida para ${mm(f.altura)} para caber na largura máxima.`);
    if (fina) {
      const oque = [fina.traco && `traço de ${mm(f.traco)}`, fina.vao && `vão de ${mm(f.vao)}`].filter(Boolean).join(" e ");
      const M = Modelos.LISTA[modelo], porAltura = M.campos.includes("altura");
      const cabe = (!porAltura || fina.altura <= Criar.FAIXAS.altura[1]) && fina.largura <= Criar.FAIXAS.larguraMax[1];
      const largura = fina.largura > medidas().larguraMax ? ` e a largura máxima para ${fina.largura} mm` : "";
      const troca = bico !== "0.2" && !Criar.letraFina(f, limiteDo("0.2")) ? "use o bico 0.2" : "";
      const maior = porAltura ? `aumente a letra para ${mm1(fina.altura)} mm${largura}` : `aumente ${M.largura === "Diâmetro" ? "o diâmetro" : "a largura"} para ${fina.largura} mm`;
      const saida = [cabe && maior, troca].filter(Boolean).join(" ou ") || "tente outra fonte ou um texto mais curto";
      sai.push(`Fino para o bico ${bico}: ${oque}, e o mínimo é ${mm(limite)}. ${saida[0].toUpperCase()}${saida.slice(1)}.`);
    }
    return sai;
  }

  function desenho(f) {
    const l = f.largura + 2, a = f.comprimento + 2, limite = limiteDo(bico);
    const marcas = Criar.letraFina(f, limite) ? f.finos(limite).map(([x, y]) => `<circle cx="${x.toFixed(2)}" cy="${(-y).toFixed(2)}" r=".45"/>`).join("") : "";
    return `<svg class="criar-desenho" viewBox="${-l / 2} ${-a / 2} ${l} ${a}" role="img" aria-label="Prévia de ${UI.escapeHtml(f.nome)}">
      <path class="criar-placa" fill-rule="evenodd" d="${Forma.caminho(f.placa)}"/>
      <path class="criar-nome" fill-rule="evenodd" d="${Forma.caminho(f.letras)}"/>
      <g class="criar-fino">${marcas}</g></svg>`;
  }

  function cartao(p, i) {
    const nome = UI.escapeHtml(p.nome);
    if (p.erro) return `<article class="item-card criar-cartao"><strong>${nome}</strong><p class="criar-aviso">${UI.escapeHtml(p.erro)}</p></article>`;
    const f = p.forma;
    return `<article class="item-card criar-cartao">
      ${desenho(f)}
      <div class="criar-linha"><div><strong>${nome}</strong>
        <span class="hint">${mm1(f.largura)} × ${mm1(f.comprimento)} × ${mm1(f.espessura)} mm</span></div>
        <button type="button" class="btn btn-secondary btn-sm" data-baixar="${i}" aria-label="Baixar ${nome}">Baixar</button></div>
      ${avisos(f).map((a) => `<p class="criar-aviso">${UI.escapeHtml(a)}</p>`).join("")}
    </article>`;
  }

  function mostrar(lista) {
    const boas = pecas.filter((p) => p.forma), erros = pecas.length - boas.length;
    const finas = boas.filter((p) => Criar.letraFina(p.forma, limiteDo(bico))).length;
    $("criarPecas").innerHTML = pecas.map(cartao).join("");
    $("criarVazio").hidden = pecas.length > 0;
    const notas = [];
    if (finas) notas.push(`${Formato.plural(finas, "nome")} com letra fina para o bico ${bico}.`);
    if (erros) notas.push(`${Formato.plural(erros, "nome")} sem arquivo: veja o motivo no cartão.`);
    if (lista.repetidos.length) notas.push(`Repetido na lista: ${lista.repetidos.join(", ")}. Cada linha gera o seu arquivo.`);
    if (lista.longos.length) notas.push(`Passou de ${Criar.MAX_LETRAS} letras e ficou de fora: ${lista.longos.map((n) => `${n.slice(0, 20)}…`).join(", ")}.`);
    if (lista.cortados) notas.push(`A lista vai até ${Criar.MAX_NOMES} nomes; ${lista.cortados} ficaram de fora.`);
    if (Modelos.LISTA[modelo].aviso && boas.length) notas.unshift(Modelos.LISTA[modelo].aviso);
    $("criarNotas").textContent = notas.join(" ");
    $("criarNotas").hidden = !notas.length;
    $("btnCriarTodos").disabled = $("btnCriarPedido").disabled = !boas.length;
    $("btnCriarTodos").textContent = boas.length > 1 ? `Baixar os ${boas.length} arquivos` : "Baixar o arquivo";
  }

  // --------------------------------------------------------------- Desenhar

  async function atualizar() {
    const esta = ++rodada, lista = Criar.lerLista($("criarLista").value), m = medidas();
    const M = Modelos.LISTA[modelo], comLogo = M.logo ? logo : null;
    // O redondo sai também só com a logo, sem nome nenhum.
    const nomes = lista.nomes.length || !comLogo ? lista.nomes : [""];
    if (!nomes.length) { pecas = []; mostrar(lista); return; }
    $("btnCriarTodos").disabled = $("btnCriarPedido").disabled = true;
    let f;
    try { f = await Chaveiro.carregarFonte(fonte); }
    catch (e) {
      if (esta !== rodada) return;
      pecas = [];
      mostrar(lista);
      $("criarNotas").textContent = "Não consegui abrir esta fonte. Confira a conexão e tente de novo.";
      $("criarNotas").hidden = false;
      return;
    }
    const arquivos = Criar.nomesDeArquivo(nomes.map((n) => n || "Logo"), `${M.prefixo} - `), novas = [], prontas = new Map();
    for (const [i, escrito] of nomes.entries()) {
      const texto = M.texto ? M.texto(escrito) : escrito, nome = texto || "Logo";
      if (esta !== rodada) return;          // a pessoa mexeu de novo: vale a rodada nova
      const falta = Criar.faltam(texto, f.tem);
      if (falta.length) novas.push({ nome, erro: `A fonte ${f.rotulo} não tem: ${falta.join(" ")}` });
      else {
        try {
          if (!prontas.has(nome)) prontas.set(nome, M.montar(texto, f, m, comLogo));
          novas.push({ nome, texto, arquivo: arquivos[i], forma: prontas.get(nome) });
        } catch (e) { novas.push({ nome, erro: "Não consegui desenhar este nome. Tente outra fonte ou outro tamanho." }); }
      }
      if (nomes.length > 3) $("btnCriarTodos").textContent = `Desenhando ${i + 1} de ${nomes.length}…`;
      await respirar();
    }
    if (esta !== rodada) return;
    pecas = novas;
    mostrar(lista);
  }

  function agendar() {
    rodada++;                               // o que estava sendo desenhado já não serve
    $("btnCriarTodos").disabled = $("btnCriarPedido").disabled = true;
    clearTimeout(espera);
    espera = setTimeout(atualizar, 350);
  }

  // ---------------------------------------------------------------- Baixar

  function entregar(dados, nome, tipo) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([dados], { type: tipo }));
    a.download = nome;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  async function baixar(quais) {
    const prontos = [], falhou = [];
    for (const p of quais) {
      try { prontos.push({ nome: p.arquivo, dados: await Chaveiro.arquivo(p.forma) }); }
      catch (e) { falhou.push(p.nome); }
      await respirar();
    }
    if (prontos.length === 1) entregar(prontos[0].dados, prontos[0].nome, "model/3mf");
    else if (prontos.length) entregar(await Arquivo3D.zip(prontos), `${Modelos.LISTA[modelo].prefixo} - ${prontos.length} nomes.zip`, "application/zip");
    if (falhou.length) UI.flash(`Sem arquivo, o desenho saiu com defeito: ${falhou.join(", ")}. Mude um pouco o tamanho.`);
    else UI.flash(prontos.length === 1 ? "Arquivo pronto. Confira no Bambu Studio antes de imprimir." : `${prontos.length} arquivos prontos, num zip. Confira no Bambu Studio antes de imprimir.`);
  }

  // ---------------------------------------------------------------- Modelo

  /** Mostra só o que o modelo usa, com as medidas de partida dele. */
  function trocarModelo(qual) {
    modelo = qual;
    const M = Modelos.LISTA[qual], padrao = { ...Criar.PADRAO, ...M.padrao };
    for (const [k, id] of Object.entries(MEDIDAS)) {
      $(id).value = padrao[k];
      $(id).closest(".field").hidden = !M.campos.includes(k);
    }
    $("criarLarguraRotulo").textContent = M.largura || "Largura máxima";
    $("criarCampoLogo").hidden = !M.logo;
    $("criarCampoCorNome").hidden = qual === "carimbo";
    $("criarListaRotulo").textContent = qual === "placa" ? "Placas, uma por linha" : M.logo ? "Nomes, um por linha (opcional)" : qual === "carimbo" ? "Textos, um por linha" : "Nomes, um por linha";
    $("criarPecas").classList.toggle("criar-uma-cor", qual === "carimbo");
    agendar();
  }

  async function lerImagem() {
    logo = null;
    $("criarLogoErro").textContent = "";
    const esta = imagem;
    if (esta) {
      try { const lida = await Modelos.lerLogo(esta, $("criarLogoClara").checked); if (esta !== imagem) return; logo = lida; }
      catch (e) { if (esta === imagem) $("criarLogoErro").textContent = e.message; }
    }
    agendar();
  }

  // ---------------------------------------------------------------- Pedido

  /** Cada nome vira um item do pedido, com o nome no detalhe. */
  function fazerPedido() {
    const p = UI.Produtos.produto($("criarProduto").value), itens = new Map();
    pecas.filter((x) => x.forma).forEach((x) => {
      const ja = itens.get(x.texto);
      if (ja) { ja.qtd++; return; }
      itens.set(x.texto, { nome: p ? p.nome : Modelos.LISTA[modelo].rotulo, produtoId: p ? p.id : "", detalhe: x.texto, qtd: 1,
        ...(p && (p.precoPadrao || p.precoSugerido) ? { precoUnit: p.precoPadrao || Number(p.precoSugerido.toFixed(2)) } : {}) });
    });
    UI.Pedido.editar(null, [...itens.values()]);
  }

  /** Abre a tela já com os nomes, vindos de um pedido. */
  function abrir(nomes) {
    $("criarLista").value = nomes.join("\n");
    UI.showView("criar");
    agendar();
  }

  /** A lista de produtos pode ter mudado desde a última vez. */
  function atualizarProdutos() {
    const antes = $("criarProduto").value;
    $("criarProduto").innerHTML = `<option value="">Sem cadastro</option>${UI.Produtos.opcoesHtml(antes)}`;
  }

  // ---------------------------------------------------------------- Ligação

  function escolher(id, aoMudar) {
    $(id).addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      $(id).querySelectorAll(".chip").forEach((c) => {
        c.classList.toggle("is-active", c === chip);
        c.setAttribute("aria-pressed", c === chip);
      });
      aoMudar(chip.dataset.valor);
    });
  }

  function pintar() {
    $("criarPecas").style.setProperty("--cor-placa", $("criarCorPlaca").value);
    $("criarPecas").style.setProperty("--cor-nome", $("criarCorNome").value);
  }

  function bind() {
    for (const [k, id] of Object.entries(MEDIDAS)) {
      [$(id).min, $(id).max] = Criar.FAIXAS[k];
      $(id).value = Criar.PADRAO[k];
      $(id).addEventListener("input", agendar);
      $(id).addEventListener("change", () => { $(id).value = medidas()[k]; });
    }
    for (const [qual, id] of Object.entries(LIMITES)) {
      $(id).value = limiteDo(qual);
      $(id).addEventListener("change", () => {
        const ajustes = { ...Storage.getNegocio().limiteLetraFina, [qual]: $(id).value };
        const valor = Criar.limite(qual, ajustes);
        $(id).value = valor;
        Storage.saveNegocio({ limiteLetraFina: { ...ajustes, [qual]: valor } });
        mostrar(Criar.lerLista($("criarLista").value));
      });
    }
    $("criarLista").addEventListener("input", agendar);
    escolher("criarModelo", trocarModelo);
    $("criarLogo").addEventListener("change", () => { imagem = $("criarLogo").files[0] || null; lerImagem(); });
    $("criarLogoClara").addEventListener("change", lerImagem);
    $("btnCriarPedido").addEventListener("click", fazerPedido);
    escolher("criarFonte", (v) => { fonte = v; agendar(); });
    escolher("criarBico", (v) => { bico = v; mostrar(Criar.lerLista($("criarLista").value)); });
    ["criarCorPlaca", "criarCorNome"].forEach((id) => $(id).addEventListener("input", pintar));
    pintar();

    $("criarPecas").addEventListener("click", (e) => {
      const b = e.target.closest("[data-baixar]");
      if (b) baixar([pecas[b.dataset.baixar]]);
    });
    $("btnCriarTodos").addEventListener("click", () => baixar(pecas.filter((p) => p.forma)));
  }

  return { bind, abrir, atualizar: atualizarProdutos };
})();
