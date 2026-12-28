/* =========================================================================
   Calcula.AI — criar/chaveiro.js
   O modelo "Chaveiro com nome": placa que acompanha as letras, argola à
   esquerda e o nome em relevo. Cada cor é uma parte. O nome fica inteiro
   acima da placa, então a impressora troca de cor uma vez só.
   Precisa do canvas do navegador para desenhar a letra; não mexe na tela.
   ========================================================================= */

const Chaveiro = (() => {

  /**
   * Fontes que vão junto com o app (licença livre SIL OFL, em fontes/).
   * espaco: folga a mais entre as letras, em partes do tamanho da fonte, para o
   * bico passar. A cursiva não tem, porque as letras dela são ligadas.
   */
  const FONTES = {
    reta: { rotulo: "Reta", familia: "Criar Reta", espaco: 0.05, arquivo: "fontes/RussoOne-Regular.ttf" },
    redonda: { rotulo: "Redonda", familia: "Criar Redonda", espaco: 0.05, arquivo: "fontes/Poppins-Bold.ttf" },
    cursiva: { rotulo: "Cursiva", familia: "Criar Cursiva", espaco: 0, arquivo: "fontes/DancingScript-Bold.ttf" },
  };

  const PONTO = 0.05;         // mm por ponto no desenho das letras
  const PONTO_PLACA = 0.1;    // a placa não tem detalhe fino
  const _prontas = {};

  /** Baixa a fonte uma vez e guarda quais caracteres ela tem. */
  function carregarFonte(chave, raiz = "") {
    const f = FONTES[chave];
    if (!_prontas[chave]) {
      _prontas[chave] = (async () => {
        const r = await fetch(raiz + f.arquivo);
        if (!r.ok) throw new Error("fonte não encontrada");
        const dados = await r.arrayBuffer(), tem = Criar.caracteresDaFonte(dados);
        document.fonts.add(await new FontFace(f.familia, dados).load());
        return { ...f, tem };
      })();
      _prontas[chave].catch(() => { delete _prontas[chave]; });   // sem rede agora: tenta de novo depois
    }
    return _prontas[chave];
  }

  const _tela = () => document.createElement("canvas").getContext("2d", { willReadFrequently: true });

  /** Navegador sem letterSpacing ignora a folga e desenha as letras como a fonte manda. */
  function _usar(c, fonte, px) {
    c.font = `${px}px "${fonte.familia}"`;
    c.letterSpacing = `${px * fonte.espaco}px`;
  }

  /** Desenha o nome numa grade de 0 a 1. O (0, 0) em mm é o começo da linha de base. */
  function _desenhar(nome, fonte, px, mm, folga) {
    const c = _tela();
    _usar(c, fonte, px);
    const m = c.measureText(nome), borda = Math.ceil(folga / mm) + 2;
    const x0 = Math.ceil(m.actualBoundingBoxLeft) + borda, y0 = Math.ceil(m.actualBoundingBoxAscent) + borda;
    const l = x0 + Math.ceil(m.actualBoundingBoxRight) + borda, a = y0 + Math.ceil(m.actualBoundingBoxDescent) + borda;
    c.canvas.width = l; c.canvas.height = a;
    _usar(c, fonte, px);      // mudar o tamanho apaga a fonte
    c.fillText(nome, x0, y0);
    const d = c.getImageData(0, 0, l, a).data, v = new Float32Array(l * a);
    for (let i = 0; i < v.length; i++) v[i] = d[4 * i + 3] / 255;
    return { l, a, v, x0, y0 };
  }

  /** As letras em mm; o (0, 0) é o começo da linha de base. */
  function letras(nome, fonte, altura) {
    const c = _tela();
    _usar(c, fonte, 1000);
    const cap = c.measureText("H").actualBoundingBoxAscent / 1000;
    const g = _desenhar(nome, fonte, altura / cap / PONTO, PONTO, 0);
    const soltas = Forma.contornos(g, PONTO).map((v) => Forma.simplificar(v, 0.01)).filter((v) => Math.abs(Forma.area(v)) > 0.02);
    const lista = Forma.mover(Forma.areas(soltas), -g.x0 * PONTO, g.y0 * PONTO);
    if (!lista.length) throw new Error("nome sem desenho");
    return lista;
  }

  /** A peça de qualquer modelo: centralizada e com tudo o que a tela precisa dizer. */
  function pronta(nome, altura, m, desenho, placa) {
    const b = Forma.caixa(placa), dx = -(b[0] + b[2]) / 2, dy = -(b[1] + b[3]) / 2;
    const fino = Forma.medir(desenho);
    return {
      nome, altura,
      letras: Forma.mover(desenho, dx, dy), placa: Forma.mover(placa, dx, dy),
      largura: b[2] - b[0], comprimento: b[3] - b[1], espessura: m.base + m.relevo,
      base: m.base, relevo: m.relevo,
      traco: fino.traco, vao: fino.vao,
      finos: (limite) => fino.finos(limite).map(([x, y]) => [x + dx, y + dy]),
    };
  }

  /**
   * @param {string} nome
   * @param {{familia:string, espaco:number}} fonte já carregada
   * @param {object} m Criar.medidas()
   * @returns áreas em mm, centralizadas, com tudo o que a tela precisa dizer
   */
  function montar(nome, fonte, m) {
    // Quanto a letra mede numa fonte de 1000 pontos, para achar o tamanho certo.
    const c = _tela();
    _usar(c, fonte, 1000);
    const cap = c.measureText("H").actualBoundingBoxAscent / 1000, med = c.measureText(nome);
    const largura1 = (med.actualBoundingBoxLeft + med.actualBoundingBoxRight) / 1000 / cap;   // por mm de altura
    const fixo = 2 * m.contorno + m.furo + m.parede;      // placa dos dois lados e a argola
    const altura = Math.min(m.altura, Math.max(1, (m.larguraMax - fixo) / largura1));

    // Letras
    const nomeEmMm = letras(nome, fonte, altura);
    const [x1, , x2] = Forma.caixa(nomeEmMm);

    // Placa: as letras crescidas, uma barra que segura palavras separadas e a argola
    const raioFora = m.furo / 2 + m.parede, cx = x1 - m.contorno - m.furo / 2, cy = altura / 4;
    const p = _desenhar(nome, fonte, altura / cap / PONTO_PLACA, PONTO_PLACA, m.contorno + raioFora * 2 + 2);
    const crua = { l: p.l, a: p.a, v: p.v };
    const ponto = (x, y) => [Math.round(p.x0 + x / PONTO_PLACA), Math.round(p.y0 - y / PONTO_PLACA)];
    const [bx1, by1] = ponto(x1, altura / 2), [bx2, by2] = ponto(x2, 0);
    for (let y = by1; y <= by2; y++) crua.v.fill(1, y * p.l + bx1, y * p.l + bx2 + 1);
    // A argola entra menor porque cresce junto com as letras.
    const [ax, ay] = ponto(cx, cy), ra = Math.max(0.5, (raioFora - m.contorno) / PONTO_PLACA);
    for (let y = -Math.ceil(ra); y <= ra; y++) for (let x = -Math.ceil(ra); x <= ra; x++) {
      if (x * x + y * y <= ra * ra) crua.v[(ay + y) * p.l + ax + x] = 1;
    }
    const cheia = Forma.crescer(crua, m.contorno / PONTO_PLACA, 1 / PONTO_PLACA);
    const placa = Forma.mover(Forma.areas(Forma.contornos(cheia, PONTO_PLACA).map((v) => Forma.simplificar(v, 0.03))), -p.x0 * PONTO_PLACA, p.y0 * PONTO_PLACA)
      .map((f) => ({ fora: f.fora, furos: [] }));      // buraco no meio da placa só enfraquece
    if (placa.length !== 1) throw new Error("placa em pedaços");
    placa[0].furos.push(Forma.circulo(cx, cy, m.furo / 2).reverse());

    return { ...pronta(nome, altura, m, nomeEmMm, placa), reduzida: altura < m.altura - 0.005 };
  }

  /** As duas partes, conferidas. Malha com defeito para aqui e não vira arquivo. */
  function partes(peca) {
    const lista = [
      { nome: "Placa", filamento: 1, malha: Forma.extrudar(peca.placa, 0, peca.base) },
      { nome: "Desenho", filamento: peca.umaCor ? 1 : 2, malha: Forma.extrudar(peca.letras, peca.base, peca.base + peca.relevo) },
    ];
    for (const p of lista) if (!Forma.conferir(p.malha).ok) throw new Error(`malha aberta em ${p.nome}`);
    return lista;
  }

  /** @returns {Promise<Uint8Array>} o .3mf */
  async function arquivo(peca) { return Arquivo3D.tresMF(peca.nome, partes(peca)); }

  return { FONTES, carregarFonte, letras, pronta, montar, partes, arquivo };
})();
