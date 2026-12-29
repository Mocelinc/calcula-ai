/* =========================================================================
   Calcula.AI — criar/modelos.js
   Os modelos da tela Criar e o que cada um pergunta. O chaveiro de contorno
   mora em chaveiro.js; aqui estão a placa de carro, o redondo e os carimbos,
   e a leitura da imagem que vira logo. Todos devolvem a mesma peça: uma placa
   embaixo e o desenho em cima.
   Precisa do canvas do navegador; não mexe na tela.
   ========================================================================= */

const Modelos = (() => {

  const PONTO = 0.1;          // mm por ponto nas formas lisas
  const MAX_PONTOS = 4000;    // logo mais detalhada que isso trava o celular e não imprime

  // ------------------------------------------------------- Formas prontas

  /** Distância até um retângulo de canto redondo no centro. Negativa por dentro. */
  const retangulo = (l, a, r) => (x, y) => {
    const qx = Math.abs(x) - l / 2 + r, qy = Math.abs(y) - a / 2 + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
  const disco = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;
  const juntar = (f, g) => (x, y) => Math.min(f(x, y), g(x, y));
  const tirar = (f, g) => (x, y) => Math.max(f(x, y), -g(x, y));

  /** Da distância até a borda ao contorno em mm, dentro da caixa dada. */
  function desenhar(dist, [x1, y1, x2, y2]) {
    const l = Math.ceil((x2 - x1) / PONTO) + 4, a = Math.ceil((y2 - y1) / PONTO) + 4, v = new Float32Array(l * a);
    const ox = x1 - 2 * PONTO, oy = y2 + 2 * PONTO;
    for (let j = 0; j < a; j++) for (let i = 0; i < l; i++) {
      v[j * l + i] = Math.min(1, Math.max(0, 0.5 - dist(ox + (i + 0.5) * PONTO, oy - (j + 0.5) * PONTO) / PONTO));
    }
    return Forma.mover(Forma.areas(Forma.contornos({ l, a, v }, PONTO).map((c) => Forma.simplificar(c, 0.02))), ox, oy);
  }

  /** O texto no maior tamanho que cabe na caixa, centrado em (cx, cy). */
  function encaixar(texto, fonte, altura, largura, alto, cx, cy) {
    let letras = Chaveiro.letras(texto, fonte, altura), b = Forma.caixa(letras);
    const k = Math.min(largura / (b[2] - b[0]), alto / (b[3] - b[1]));
    if (k < 1) { altura *= k; letras = Chaveiro.letras(texto, fonte, altura); b = Forma.caixa(letras); }
    return { altura, letras: Forma.mover(letras, cx - (b[0] + b[2]) / 2, cy - (b[1] + b[3]) / 2) };
  }

  /** Vira ao contrário, como num espelho. Inverter a volta mantém o lado de fora para fora. */
  const espelhar = (lista) => lista.map((g) => {
    const m = (c) => c.map(([x, y]) => [-x, y]).reverse();
    return { fora: m(g.fora), furos: g.furos.map(m) };
  });

  // ------------------------------------------------------------- Modelos

  function placaDeCarro(texto, fonte, m) {
    const l = m.larguraMax, a = l * 0.325;             // proporção de uma placa de verdade
    const cx = -l / 2 - m.furo / 2, raio = m.furo / 2 + m.parede;
    const placa = desenhar(juntar(retangulo(l, a, 2), disco(cx, 0, raio)), [cx - raio, -a / 2, l / 2, a / 2]);
    placa[0].furos.push(Forma.circulo(cx, 0, m.furo / 2).reverse());
    const moldura = desenhar(tirar(retangulo(l - 1.6, a - 1.6, 1.4), retangulo(l - 4, a - 4, 0.8)), [-l / 2, -a / 2, l / 2, a / 2]);
    const t = encaixar(texto, fonte, a - 7, l - 8, a - 7, 0, 0);
    return Chaveiro.pronta(texto, t.altura, m, [...moldura, ...t.letras], placa);
  }

  /** Anel, logo e texto dentro de um círculo de raio r. */
  function noCirculo(texto, fonte, r, logo) {
    const ri = r - 3.2, desenho = desenhar(tirar(disco(0, 0, r - 0.8), disco(0, 0, r - 2)), [-r, -r, r, r]);
    let altura = 0;
    if (logo) {
      const k = texto ? Math.min(1.3 * ri / logo.l, 0.95 * ri / logo.a) : ri / logo.raio;
      desenho.push(...Chaveiro.posicionar(logo, k * Math.max(logo.l, logo.a), 0, texto ? 0.3 * ri : 0));
    }
    if (texto) {
      const t = logo ? encaixar(texto, fonte, 0.36 * ri, 1.4 * ri, 0.36 * ri, 0, -0.52 * ri) : encaixar(texto, fonte, 0.8 * ri, 1.8 * ri, 0.8 * ri, 0, 0);
      altura = t.altura;
      desenho.push(...t.letras);
    }
    return { desenho, altura };
  }

  function redondo(texto, fonte, m, logo) {
    const r = m.larguraMax / 2, cy = r + m.furo / 2, raio = m.furo / 2 + m.parede;
    const placa = desenhar(juntar(disco(0, 0, r), disco(0, cy, raio)), [-r, -r, r, cy + raio]);
    placa[0].furos.push(Forma.circulo(0, cy, m.furo / 2).reverse());
    const { desenho, altura } = noCirculo(texto, fonte, r, logo);
    return Chaveiro.pronta(texto, altura, m, desenho, placa);
  }

  /** Com cabo o bloco precisa de lugar para o encaixe. A bolinha na borda marca o lado de cima. */
  const MIN_CABO = 12, MARCA = 1.5;

  /** O carimbo é o desenho espelhado em cima de um bloco, tudo da mesma cor. */
  const carimbar = (texto, altura, m, desenho, bloco) => ({ ...Chaveiro.pronta(texto, altura, m, espelhar(desenho), bloco), umaCor: true });

  /** Logo em cima e texto embaixo, cada um no maior tamanho que cabe. */
  function carimbo(texto, fonte, m, logo) {
    const livre = m.larguraMax - 2 * m.contorno, desenho = [];
    let altura = 0, lado = 0, topo = 0;
    if (texto) {
      const t = encaixar(texto, fonte, m.altura, livre, Infinity, 0, 0);
      altura = t.altura;
      desenho.push(...t.letras);
      topo = Forma.caixa(t.letras)[3] + Math.max(2, m.altura / 4);
    }
    if (logo) {
      const maior = Math.max(logo.l, logo.a);
      lado = Math.min(m.logo, livre * maior / logo.l);
      desenho.push(...Chaveiro.posicionar(logo, lado, 0, topo + lado * logo.a / maior / 2));
    }
    const b = Forma.caixa(desenho), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    const minimo = m.cabo ? MIN_CABO : 0;
    const l = Math.max(minimo, b[2] - b[0] + 2 * m.contorno), a = Math.max(minimo, b[3] - b[1] + 2 * m.contorno);
    const bloco = desenhar(juntar(retangulo(l, a, Math.min(2, a / 4)), disco(0, a / 2, MARCA)), [-l / 2, -a / 2, l / 2, a / 2 + MARCA]);
    return { ...carimbar(texto, altura, m, Forma.mover(desenho, -cx, -cy), bloco), reduzida: texto !== "" && altura < m.altura - 0.005, logo: lado };
  }

  function carimboRedondo(texto, fonte, m, logo) {
    const r = m.larguraMax / 2, { desenho, altura } = noCirculo(texto, fonte, r, logo);
    return carimbar(texto, altura, m, desenho, desenhar(juntar(disco(0, 0, r), disco(0, r, MARCA)), [-r, -r, r, r + MARCA]));
  }

  /** Os quadradinhos do QR em mm, com o centro em (0, cy). */
  function desenharQr(grade, lado, cy) {
    const K = 6, n = grade.length, l = n * K + 4, v = new Float32Array(l * l), mm = lado / (n * K);
    grade.forEach((linha, y) => linha.forEach((preto, x) => {
      if (preto) for (let j = 0; j < K; j++) v.fill(1, (y * K + j + 2) * l + x * K + 2, (y * K + j + 2) * l + x * K + 2 + K);
    }));
    return Forma.mover(Forma.areas(Forma.contornos({ l, a: l, v }, mm).map((c) => Forma.simplificar(c, 0.01))), -lado / 2 - 2 * mm, cy + lado / 2 + 2 * mm);
  }

  /** De cima para baixo: logo, QR e texto. A borda clara em volta do QR faz parte dele. */
  function placaQr(texto, fonte, m, logo) {
    const modulo = m.qr / m.grade.length, borda = 4 * modulo, l = m.qr + 2 * borda, resto = [];
    let baixo = -m.qr / 2 - borda, cima = m.qr / 2 + borda, altura = 0, lado = 0;
    if (texto) {
      const t = encaixar(texto, fonte, m.altura, l - 8, Infinity, 0, 0), b = Forma.caixa(t.letras);
      altura = t.altura;
      resto.push(...Forma.mover(t.letras, 0, baixo - b[3]));
      baixo -= b[3] - b[1] + 4;
    }
    if (logo) {
      const maior = Math.max(logo.l, logo.a), alto = (x) => x * logo.a / maior;
      lado = Math.min(m.logo, (l - 8) * maior / logo.l);
      resto.push(...Chaveiro.posicionar(logo, lado, 0, cima + alto(lado) / 2));
      cima += alto(lado) + 4;
    }
    if (m.pe) baixo -= Montagem.PE_FUNDO + 1;
    const a = cima - baixo, meio = (cima + baixo) / 2;
    const placa = Forma.mover(desenhar(retangulo(l, a, 3), [-l / 2, -a / 2, l / 2, a / 2]), 0, meio);
    return { ...Chaveiro.pronta(texto || "QR", altura, m, [...resto, ...desenharQr(m.grade, m.qr, 0)], placa, resto),
      reduzida: texto !== "" && altura < m.altura - 0.005, logo: lado, modulo };
  }

  /**
   * tipo e formato: como a tela agrupa. campos: o que a pessoa ajusta ("logo" é
   * o tamanho dela). padrao: medidas de partida, em mm. logo: aceita
   * imagem. nfc: a placa pode levar uma tag dentro. cabo e pe: peça que vai junto.
   */
  const LISTA = {
    nome: { tipo: "chaveiro", formato: "Contorno do desenho", rotulo: "Chaveiro", logo: true, nfc: true, montar: (texto, fonte, m, logo) => Chaveiro.montar(texto, fonte, m, logo),
      campos: ["altura", "logo", "larguraMax", "base", "relevo", "contorno", "furo"], padrao: {} },
    redondo: { tipo: "chaveiro", formato: "Redondo", rotulo: "Chaveiro redondo", logo: true, nfc: true, montar: redondo, largura: "Diâmetro",
      campos: ["larguraMax", "base", "relevo", "furo"], padrao: { larguraMax: 45 } },
    placa: { tipo: "chaveiro", formato: "Placa de carro", rotulo: "Chaveiro placa", nfc: true, montar: placaDeCarro, largura: "Largura da placa", texto: (t) => t.toLocaleUpperCase("pt-BR"),
      campos: ["larguraMax", "base", "relevo", "furo"], padrao: { larguraMax: 70 } },
    carimbo: { tipo: "carimbo", formato: "Retangular", rotulo: "Carimbo", logo: true, cabo: true, montar: carimbo,
      campos: ["altura", "logo", "larguraMax", "base", "relevo", "contorno"], padrao: { altura: 10, logo: 30, larguraMax: 60, base: 10, relevo: 2 } },
    carimboRedondo: { tipo: "carimbo", formato: "Redondo", rotulo: "Carimbo redondo", logo: true, cabo: true, montar: carimboRedondo, largura: "Diâmetro",
      campos: ["larguraMax", "base", "relevo"], padrao: { larguraMax: 45, base: 10, relevo: 2 } },
    qrMesa: { tipo: "qr", formato: "De mesa, com pé", rotulo: "Placa QR", logo: true, nfc: true, qr: true, pe: true, montar: placaQr,
      campos: ["qr", "altura", "logo", "base", "relevo"], padrao: { altura: 7, logo: 30, base: 3, relevo: 0.6 } },
    qrParede: { tipo: "qr", formato: "De parede", rotulo: "Placa QR", logo: true, nfc: true, qr: true, montar: placaQr,
      campos: ["qr", "altura", "logo", "base", "relevo"], padrao: { altura: 7, logo: 30, base: 2, relevo: 0.6 } },
  };

  /**
   * A peça pronta de qualquer modelo, com o que vai junto.
   * @param {object} m Criar.medidas(), mais nfc e cabo (sim ou não), primeira
   *   (altura da primeira camada) e grade (QR.grade), quando o modelo usa
   */
  function montar(qual, texto, fonte, m, logo) {
    const M = LISTA[qual], cabo = Boolean(M.cabo && m.cabo), pe = Boolean(M.pe);
    const vao = M.nfc && m.nfc ? Criar.vaoDaTag(m, m.primeira) : null;
    const base = Math.max(m.base, vao ? vao.base : 0, cabo ? 6 : 0);
    const peca = { ...M.montar(texto, fonte, { ...m, base, vao, cabo, pe }, logo), cabo, pe, folga: m.folga };
    if (vao) peca.tag = { ...vao, ...Montagem.lugarDaTag(peca, vao.raio) };
    return peca;
  }

  // ---------------------------------------------------------------- Logo

  const LADO = 900, BORDA = 26;      // pontos: tamanho de trabalho e folga para engrossar

  /** A cor que mais aparece na beirada da imagem é a do fundo. */
  function _corDoFundo(d, l, a) {
    const conta = new Map();
    const ver = (x, y) => {
      const i = 4 * (y * l + x), k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4;
      const s = conta.get(k) || [0, 0, 0, 0];
      s[0]++; s[1] += d[i]; s[2] += d[i + 1]; s[3] += d[i + 2];
      conta.set(k, s);
    };
    for (let x = 0; x < l; x++) { ver(x, 0); ver(x, a - 1); }
    for (let y = 0; y < a; y++) { ver(0, y); ver(l - 1, y); }
    const [n, r, g, b] = [...conta.values()].sort((p, q) => q[0] - p[0])[0];
    return [r / n, g / n, b / n];
  }

  /** O ponto que melhor separa os valores em dois grupos (método de Otsu). */
  function _melhorCorte(v) {
    const N = 64, h = new Float64Array(N);
    for (const x of v) h[Math.min(N - 1, Math.floor(x * N))]++;
    let soma = 0, w0 = 0, s0 = 0, maior = -1, de = 0, ate = 0;
    h.forEach((n, i) => { soma += n * i; });
    for (let i = 0; i < N - 1; i++) {
      w0 += h[i]; s0 += h[i] * i;
      const w1 = v.length - w0;
      if (!w0 || !w1) continue;
      const q = w0 * w1 * (s0 / w0 - (soma - s0) / w1) ** 2;
      if (q > maior * (1 + 1e-9)) { maior = q; de = ate = i; } else if (q >= maior * (1 - 1e-9)) ate = i;
    }
    return Math.min(0.85, Math.max(0.15, ((de + ate) / 2 + 1) / N));
  }

  /**
   * Mede, em cada ponto, quanto a cor se afasta da cor do fundo. Assim uma
   * logo amarela no branco vale tanto quanto uma preta, e uma branca no preto
   * também. Puro: recebe os pontos em RGBA, como o canvas entrega.
   * @returns {{l:number, a:number, v:Float32Array, corte:number}} com folga em volta
   */
  function lerPontos(d, l, a) {
    let vazados = 0, pintados = 0, claros = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) vazados++;
      else { pintados++; if (Math.min(d[i], d[i + 1], d[i + 2]) > 215) claros++; }
    }
    // Sem fundo pintado, o papel é branco, a não ser que a própria logo seja branca.
    const semFundo = vazados > l * a * 0.01;
    const fundo = !semFundo ? _corDoFundo(d, l, a) : claros > pintados * 0.9 ? [0, 0, 0] : [255, 255, 255];
    const dist = new Float32Array(l * a);
    let maior = 0;
    for (let i = 0; i < dist.length; i++) {
      const j = 4 * i;
      dist[i] = Math.hypot(d[j] - fundo[0], d[j + 1] - fundo[1], d[j + 2] - fundo[2]) * d[j + 3] / 255;
      if (dist[i] > maior) maior = dist[i];
    }
    if (maior < 30) throw new Error("Não achei desenho nesta imagem: ela parece ter uma cor só.");
    for (let i = 0; i < dist.length; i++) dist[i] /= maior;
    const L = l + 2 * BORDA, A = a + 2 * BORDA, v = new Float32Array(L * A);
    for (let y = 0; y < a; y++) v.set(dist.subarray(y * l, (y + 1) * l), (y + BORDA) * L + BORDA);
    return { l: L, a: A, v, corte: _melhorCorte(dist) };
  }

  /**
   * Abre a imagem do cliente. Ela não sai do aparelho.
   * @param {Blob} arquivo PNG, SVG, JPG ou WebP
   * @returns o mesmo que lerPontos(), e se a imagem é pequena demais
   */
  async function abrirImagem(arquivo) {
    const url = URL.createObjectURL(arquivo), img = new Image();
    try {
      img.src = url;
      await img.decode();
    } catch (e) { throw new Error("Não consegui abrir esta imagem. Use PNG, JPG, SVG ou WebP."); }
    finally { URL.revokeObjectURL(url); }
    const w = img.naturalWidth || LADO, h = img.naturalHeight || LADO, k = LADO / Math.max(w, h);
    const l = Math.max(1, Math.round(w * k)), a = Math.max(1, Math.round(h * k));
    const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    c.canvas.width = l; c.canvas.height = a;
    c.imageSmoothingQuality = "high";
    c.drawImage(img, 0, 0, l, a);
    const lida = lerPontos(c.getImageData(0, 0, l, a).data, l, a);
    return { ...lida, pequena: arquivo.type !== "image/svg+xml" && Math.max(w, h) < 300 };
  }

  /**
   * Transforma a imagem aberta em contorno.
   * @param {{corte:number, engrossar:number, inverter:boolean}} ajuste
   *   corte de 0 a 1: menor pega mais da imagem; engrossar em pontos
   * @returns {{areas:Array, l:number, a:number, raio:number}} centrado no zero
   */
  function vetorizar(img, { corte = img.corte, engrossar = 0, inverter = false } = {}) {
    const { l, a } = img;
    let g = { l, a, v: new Float32Array(l * a) };
    for (let y = BORDA; y < a - BORDA; y++) for (let x = BORDA; x < l - BORDA; x++) {
      const i = y * l + x, d = img.v[i], cheio = d < corte ? 0.5 * d / corte : 0.5 + 0.5 * (d - corte) / (1 - corte);
      g.v[i] = inverter ? 1 - cheio : cheio;
    }
    if (engrossar) g = Forma.crescer(g, engrossar, 0);
    const cruas = Forma.contornos(g, 1);
    // Sujeira de JPG vira pontinho solto. Se ainda sobrar detalhe demais, alisa mais.
    for (const [tol, menor] of [[0.5, 12], [0.8, 40], [1.2, 90]]) {
      const voltas = cruas.map((x) => Forma.simplificar(x, tol)).filter((x) => x.length > 2 && Math.abs(Forma.area(x)) > menor);
      if (voltas.reduce((s, x) => s + x.length, 0) > MAX_PONTOS) continue;
      const areas = Forma.areas(voltas);
      if (!areas.length) throw new Error("Não sobrou desenho com este ajuste. Mova o controle para pegar mais da imagem.");
      const b = Forma.caixa(areas), certo = Forma.mover(areas, -(b[0] + b[2]) / 2, -(b[1] + b[3]) / 2);
      const raio = Math.max(...certo.map((q) => q.fora.reduce((m, [x, y]) => Math.max(m, Math.hypot(x, y)), 0)));
      return { areas: certo, l: b[2] - b[0], a: b[3] - b[1], raio };
    }
    throw new Error("Esta imagem tem detalhe demais, como uma foto. Use a logo limpa, num fundo liso.");
  }

  return { LISTA, montar, desenharQr, lerPontos, abrirImagem, vetorizar };
})();
