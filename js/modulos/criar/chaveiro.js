/* =========================================================================
   Calcula.AI — criar/chaveiro.js
   O chaveiro com nome, logo ou os dois: placa que acompanha o desenho, argola
   à esquerda e o desenho em relevo. Cada cor é uma parte. O nome fica inteiro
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
  function _desenhar(nome, fonte, px) {
    const c = _tela();
    _usar(c, fonte, px);
    const m = c.measureText(nome), borda = 2;
    const x0 = Math.ceil(m.actualBoundingBoxLeft) + borda, y0 = Math.ceil(m.actualBoundingBoxAscent) + borda;
    c.canvas.width = x0 + Math.ceil(m.actualBoundingBoxRight) + borda;
    c.canvas.height = y0 + Math.ceil(m.actualBoundingBoxDescent) + borda;
    _usar(c, fonte, px);      // mudar o tamanho apaga a fonte
    c.fillText(nome, x0, y0);
    return { ..._grade(c), x0, y0 };
  }

  /** O que foi pintado no canvas, de 0 a 1. */
  function _grade(c) {
    const l = c.canvas.width, a = c.canvas.height, d = c.getImageData(0, 0, l, a).data, v = new Float32Array(l * a);
    for (let i = 0; i < v.length; i++) v[i] = d[4 * i + 3] / 255;
    return { l, a, v };
  }

  /** As letras em mm; o (0, 0) é o começo da linha de base. */
  function letras(nome, fonte, altura) {
    const c = _tela();
    _usar(c, fonte, 1000);
    const cap = c.measureText("H").actualBoundingBoxAscent / 1000;
    const g = _desenhar(nome, fonte, altura / cap / PONTO);
    const soltas = Forma.contornos(g, PONTO).map((v) => Forma.simplificar(v, 0.01)).filter((v) => Math.abs(Forma.area(v)) > 0.02);
    const lista = Forma.mover(Forma.areas(soltas), -g.x0 * PONTO, g.y0 * PONTO);
    if (!lista.length) throw new Error("nome sem desenho");
    return lista;
  }

  /**
   * A peça de qualquer modelo: centralizada e com tudo o que a tela precisa dizer.
   * medido: a parte do desenho em que faz sentido procurar traço fino.
   */
  function pronta(nome, altura, m, desenho, placa, medido = desenho) {
    const b = Forma.caixa(placa), dx = -(b[0] + b[2]) / 2, dy = -(b[1] + b[3]) / 2;
    const fino = Forma.medir(medido);
    return {
      nome, altura,
      letras: Forma.mover(desenho, dx, dy), placa: Forma.mover(placa, dx, dy),
      largura: b[2] - b[0], comprimento: b[3] - b[1], espessura: m.base + m.relevo,
      base: m.base, relevo: m.relevo,
      traco: fino.traco, vao: fino.vao,
      finos: (limite) => fino.finos(limite).map(([x, y]) => [x + dx, y + dy]),
    };
  }

  /** A logo com `lado` mm na maior medida, centrada em (cx, cy). */
  function posicionar(logo, lado, cx, cy) {
    const k = lado / Math.max(logo.l, logo.a), m = (c) => c.map(([x, y]) => [x * k + cx, y * k + cy]);
    return logo.areas.map((g) => ({ fora: m(g.fora), furos: g.furos.map(m) }));
  }

  /**
   * A placa que acompanha o desenho, já com a argola à esquerda.
   * @param {Array} desenho áreas em mm
   * @param {number[]} barra [x1, y1, x2, y2] que segura pedaços separados
   * @param {number} cy altura do centro da argola
   * @param {null|{x:number, y:number, r:number}} roda a placa cresce até cobrir este círculo
   */
  function _placaEmVolta(desenho, barra, cy, m, roda) {
    const P = PONTO_PLACA, caixa = Forma.caixa(desenho), r = roda ? Math.max(0.5, roda.r - m.contorno) : 0;
    const [x1, y1, x2, y2] = roda ? [Math.min(caixa[0], roda.x - r), Math.min(caixa[1], roda.y - r), Math.max(caixa[2], roda.x + r), Math.max(caixa[3], roda.y + r)] : caixa;
    const raioFora = m.furo / 2 + m.parede, cx = x1 - m.contorno - m.furo / 2;
    // Logo com partes soltas pode deixar a placa em pedaços: arredondar mais os
    // cantos de dentro vai fechando os vãos até sobrar uma peça só.
    for (const raio of [1, 3, 8, 20, 45]) {
      const borda = m.contorno + raio + raioFora * 2 + 2, c = _tela();
      c.canvas.width = Math.ceil((x2 - x1 + 2 * borda) / P);
      c.canvas.height = Math.ceil((y2 - y1 + 2 * borda) / P);
      const ox = x1 - borda, oy = y2 + borda;
      c.setTransform(1 / P, 0, 0, 1 / P, -ox / P, oy / P);
      c.fill(new Path2D(Forma.caminho(desenho)), "evenodd");
      c.fillRect(barra[0], -barra[3], barra[2] - barra[0], barra[3] - barra[1]);
      // A argola entra menor porque cresce junto com o desenho.
      c.beginPath();
      c.arc(cx, -cy, Math.max(0.5, raioFora - m.contorno), 0, 2 * Math.PI);
      c.fill();
      if (roda) { c.beginPath(); c.arc(roda.x, -roda.y, r, 0, 2 * Math.PI); c.fill(); }
      const cheia = Forma.crescer(_grade(c), m.contorno / P, raio / P);
      const placa = Forma.mover(Forma.areas(Forma.contornos(cheia, P).map((v) => Forma.simplificar(v, 0.03))), ox, oy)
        .map((f) => ({ fora: f.fora, furos: [] }));      // buraco no meio da placa só enfraquece
      if (placa.length !== 1) continue;
      placa[0].furos.push(Forma.circulo(cx, cy, m.furo / 2).reverse());
      return placa;
    }
    throw new Error("placa em pedaços");
  }

  /**
   * @param {string} nome pode vir vazio quando há logo
   * @param {{familia:string, espaco:number}} fonte já carregada
   * @param {object} m Criar.medidas()
   * @param {{areas:Array, l:number, a:number}} [logo] fica à esquerda do nome
   * @returns áreas em mm, centralizadas, com tudo o que a tela precisa dizer
   */
  function montar(nome, fonte, m, logo) {
    // Quanto a letra mede numa fonte de 1000 pontos, para achar o tamanho certo.
    const c = _tela();
    _usar(c, fonte, 1000);
    const cap = c.measureText("H").actualBoundingBoxAscent / 1000, med = c.measureText(nome);
    const doNome = nome ? (med.actualBoundingBoxLeft + med.actualBoundingBoxRight) / 1000 / cap * m.altura : 0;
    const daLogo = logo ? m.logo * logo.l / Math.max(logo.l, logo.a) : 0, vao = nome && logo ? Math.max(2, m.altura / 4) : 0;
    const livre = m.larguraMax - 2 * m.contorno - m.furo - m.parede;      // placa dos dois lados e a argola
    const k = Math.min(1, livre / (doNome + vao + daLogo));
    const altura = nome ? Math.max(1, m.altura * k) : 0, lado = m.logo * k;

    const desenho = nome ? letras(nome, fonte, altura) : [], meio = altura / 2;
    if (logo) desenho.push(...posicionar(logo, lado, nome ? Forma.caixa(desenho)[0] - vao * k - daLogo * k / 2 : 0, meio));
    const [x1, , x2] = Forma.caixa(desenho);
    const barra = nome ? [x1, 0, x2, meio] : [x1, -1.5, 0, 1.5];
    // Nome é mais baixo que a tag: a placa ganha uma roda no meio para ela caber.
    const roda = m.vao ? { x: (x1 + x2) / 2, y: meio, r: m.vao.raio + 1.8 } : null;
    const placa = _placaEmVolta(desenho, barra, logo || roda ? meio : altura / 4, m, roda);
    return { ...pronta(nome, altura, m, desenho, placa), reduzida: nome !== "" && altura < m.altura - 0.005, logo: logo ? lado : 0 };
  }

  return { FONTES, carregarFonte, letras, posicionar, pronta, montar };
})();
