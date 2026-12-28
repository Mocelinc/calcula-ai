/* =========================================================================
   Calcula.AI — criar/modelos.js
   Os modelos da tela Criar e o que cada um pergunta. O chaveiro com nome mora
   em chaveiro.js; aqui estão a placa de carro, o redondo com logo e o
   carimbo. Todos devolvem a mesma peça: uma placa embaixo e o desenho em cima.
   Precisa do canvas do navegador; não mexe na tela.
   ========================================================================= */

const Modelos = (() => {

  const PONTO = 0.1;          // mm por ponto nas formas lisas
  const MAX_PONTOS = 6000;    // logo mais detalhada que isso trava o celular e não imprime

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

  const escalar = (lista, k) => lista.map((g) => {
    const m = (c) => c.map(([x, y]) => [x * k, y * k]);
    return { fora: m(g.fora), furos: g.furos.map(m) };
  });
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

  function redondo(texto, fonte, m, logo) {
    const r = m.larguraMax / 2, ri = r - 3.2, cy = r + m.furo / 2, raio = m.furo / 2 + m.parede;
    const placa = desenhar(juntar(disco(0, 0, r), disco(0, cy, raio)), [-r, -r, r, cy + raio]);
    placa[0].furos.push(Forma.circulo(0, cy, m.furo / 2).reverse());
    const desenho = desenhar(tirar(disco(0, 0, r - 0.8), disco(0, 0, r - 2)), [-r, -r, r, r]);
    let altura = 0;
    if (logo) {
      const k = texto ? Math.min(1.3 * ri / logo.l, 0.95 * ri / logo.a) : ri / logo.raio;
      desenho.push(...Forma.mover(escalar(logo.areas, k), 0, texto ? 0.3 * ri : 0));
    }
    if (texto) {
      const t = logo ? encaixar(texto, fonte, 0.36 * ri, 1.4 * ri, 0.36 * ri, 0, -0.52 * ri) : encaixar(texto, fonte, 0.8 * ri, 1.8 * ri, 0.8 * ri, 0, 0);
      altura = t.altura;
      desenho.push(...t.letras);
    }
    return Chaveiro.pronta(texto || "Logo", altura, m, desenho, placa);
  }

  function carimbo(texto, fonte, m) {
    const t = encaixar(texto, fonte, m.altura, m.larguraMax - 2 * m.contorno, Infinity, 0, 0);
    const b = Forma.caixa(t.letras), l = b[2] - b[0] + 2 * m.contorno, a = b[3] - b[1] + 2 * m.contorno;
    const bloco = desenhar(retangulo(l, a, Math.min(2, a / 4)), [-l / 2, -a / 2, l / 2, a / 2]);
    return { ...Chaveiro.pronta(texto, t.altura, m, espelhar(t.letras), bloco), reduzida: t.altura < m.altura - 0.005, umaCor: true };
  }

  /** campos: o que a pessoa ajusta. padrao: medidas de partida, em mm. */
  const LISTA = {
    nome: { rotulo: "Chaveiro com nome", prefixo: "Chaveiro", campos: ["altura", "larguraMax", "base", "relevo", "contorno", "furo"], padrao: {},
      montar: (texto, fonte, m) => Chaveiro.montar(texto, fonte, m) },
    placa: { rotulo: "Placa de carro", prefixo: "Placa", campos: ["larguraMax", "base", "relevo", "furo"], padrao: { larguraMax: 70 },
      largura: "Largura da placa", texto: (t) => t.toLocaleUpperCase("pt-BR"), montar: placaDeCarro },
    redondo: { rotulo: "Redondo com logo", prefixo: "Redondo", campos: ["larguraMax", "base", "relevo", "furo"], padrao: { larguraMax: 45 },
      largura: "Diâmetro", logo: true, montar: redondo },
    carimbo: { rotulo: "Carimbo", prefixo: "Carimbo", campos: ["altura", "larguraMax", "base", "relevo", "contorno"], padrao: { altura: 10, larguraMax: 60, base: 10, relevo: 2 },
      aviso: "O texto sai ao contrário de propósito: carimbado, ele aparece certo.", montar: carimbo },
  };

  // ---------------------------------------------------------------- Logo

  /**
   * Lê uma imagem e devolve o contorno do desenho. Com fundo transparente vale
   * o que está pintado; sem ele, vale a parte escura. A imagem não sai do aparelho.
   * @param {File} arquivo PNG, SVG, JPG ou WebP
   * @param {boolean} inverter vale a parte clara, ou o que não está pintado
   * @returns {Promise<{areas:Array, l:number, a:number, raio:number}>} centrado no zero
   */
  async function lerLogo(arquivo, inverter) {
    const url = URL.createObjectURL(arquivo), img = new Image();
    try {
      img.src = url;
      await img.decode();
    } catch (e) { throw new Error("Não consegui abrir esta imagem. Use PNG, SVG ou JPG."); }
    finally { URL.revokeObjectURL(url); }
    const w = img.naturalWidth || 900, h = img.naturalHeight || 900, k = 900 / Math.max(w, h);
    const l = Math.round(w * k) + 4, a = Math.round(h * k) + 4;
    const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    c.canvas.width = l; c.canvas.height = a;
    c.drawImage(img, 2, 2, l - 4, a - 4);
    const d = c.getImageData(0, 0, l, a).data, v = new Float32Array(l * a);
    let vazados = 0;
    for (let y = 2; y < a - 2; y++) for (let x = 2; x < l - 2; x++) if (d[4 * (y * l + x) + 3] < 128) vazados++;
    const temFundo = vazados < (l - 4) * (a - 4) * 0.01;
    for (let y = 2; y < a - 2; y++) for (let x = 2; x < l - 2; x++) {
      const i = y * l + x, claro = (0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]) / 255;
      const cheio = temFundo ? 1 - claro : d[4 * i + 3] / 255;
      v[i] = inverter ? 1 - cheio : cheio;
    }
    const voltas = Forma.contornos({ l, a, v }, 1).map((x) => Forma.simplificar(x, 0.5)).filter((x) => Math.abs(Forma.area(x)) > 12);
    if (voltas.reduce((s, x) => s + x.length, 0) > MAX_PONTOS) throw new Error("Esta imagem tem detalhe demais. Use um desenho liso, de uma cor só.");
    const areas = Forma.areas(voltas);
    if (!areas.length) throw new Error("Não achei desenho nesta imagem. Tente marcar \"usar a parte clara\".");
    const b = Forma.caixa(areas), certo = Forma.mover(areas, -(b[0] + b[2]) / 2, -(b[1] + b[3]) / 2);
    const raio = Math.max(...certo.flatMap((g) => g.fora.map(([x, y]) => Math.hypot(x, y))));
    return { areas: certo, l: b[2] - b[0], a: b[3] - b[1], raio };
  }

  return { LISTA, lerLogo };
})();
