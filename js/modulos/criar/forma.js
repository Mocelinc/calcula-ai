/* =========================================================================
   Calcula.AI — criar/forma.js
   Geometria das peças: do desenho em pontos (uma grade de 0 a 1) até a
   malha fechada que a impressora entende. Puro: sem DOM e sem storage.

   Um contorno é uma lista [[x, y], ...] em mm, com o y para cima. Uma área é
   { fora: contorno, furos: [contorno, ...] }: fora em sentido anti-horário,
   furos em sentido horário.
   ========================================================================= */

const Forma = (() => {

  // ------------------------------------------------- Da grade ao contorno

  /**
   * Segue a linha onde a grade passa de 0,5 e devolve cada volta fechada.
   * O ponto exato entre dois vizinhos sai da proporção dos valores deles, por
   * isso o contorno é bem mais preciso que o tamanho do ponto.
   * @param {{l:number, a:number, v:ArrayLike<number>}} grade largura, altura, valores
   * @param {number} mm tamanho de um ponto
   */
  function contornos({ l, a, v }, mm) {
    const em = (x, y) => (x < 0 || y < 0 || x >= l || y >= a ? 0 : v[y * l + x]);
    const L = l + 2, ponto = new Map(), prox = new Map();
    const corte = (p, q) => Math.min(0.999, Math.max(0.001, (0.5 - p) / (q - p)));
    // Cada aresta da grade tem um número só; é ele que liga um trecho ao outro.
    const horiz = (x, y) => {
      const id = 2 * ((y + 1) * L + x + 1);
      if (!ponto.has(id)) ponto.set(id, [(x + 0.5 + corte(em(x, y), em(x + 1, y))) * mm, -(y + 0.5) * mm]);
      return id;
    };
    const vert = (x, y) => {
      const id = 2 * ((y + 1) * L + x + 1) + 1;
      if (!ponto.has(id)) ponto.set(id, [(x + 0.5) * mm, -(y + 0.5 + corte(em(x, y), em(x, y + 1))) * mm]);
      return id;
    };
    for (let y = -1; y < a; y++) for (let x = -1; x < l; x++) {
      const p = em(x, y), q = em(x + 1, y), r = em(x + 1, y + 1), s = em(x, y + 1);
      const caso = (p >= 0.5 ? 8 : 0) + (q >= 0.5 ? 4 : 0) + (r >= 0.5 ? 2 : 0) + (s >= 0.5 ? 1 : 0);
      if (caso === 0 || caso === 15) continue;
      // Lados da casa: cima, direita, baixo, esquerda. O trecho anda com o
      // lado cheio à esquerda, então o contorno de fora sai anti-horário.
      const lados = [() => horiz(x, y), () => vert(x + 1, y), () => horiz(x, y + 1), () => vert(x, y)];
      const cheio = [p >= 0.5, q >= 0.5, r >= 0.5, s >= 0.5];   // canto que começa cada lado
      const sai = [], entra = [];
      for (let i = 0; i < 4; i++) {
        if (cheio[i] && !cheio[(i + 1) % 4]) entra.push(i);
        if (!cheio[i] && cheio[(i + 1) % 4]) sai.push(i);
      }
      if (sai.length === 1) prox.set(lados[sai[0]](), lados[entra[0]]());
      else {
        // Dois cantos cheios em diagonal: o meio decide se eles se tocam.
        const juntos = (p + q + r + s) / 4 >= 0.5;
        for (const i of sai) prox.set(lados[i](), lados[(i + (juntos ? 3 : 1)) % 4]());
      }
    }
    const voltas = [];
    for (const inicio of [...prox.keys()]) {
      const volta = [];
      let id = inicio;
      while (prox.has(id)) { volta.push(ponto.get(id)); const n = prox.get(id); prox.delete(id); id = n; }
      if (volta.length > 2) voltas.push(volta);
    }
    return voltas;
  }

  /** Área com sinal: positiva quando anda no sentido anti-horário. */
  function area(c) {
    let s = 0;
    for (let i = 0, j = c.length - 1; i < c.length; j = i++) s += c[j][0] * c[i][1] - c[i][0] * c[j][1];
    return s / 2;
  }

  /** Tira os pontos que desviam menos que `tol` mm da linha reta. */
  function simplificar(c, tol) {
    const n = c.length;
    let longe = 0, maior = -1;
    for (let i = 1; i < n; i++) {
      const d = Math.hypot(c[i][0] - c[0][0], c[i][1] - c[0][1]);
      if (d > maior) { maior = d; longe = i; }
    }
    const fica = new Uint8Array(n), fila = [[0, longe], [longe, n]];
    fica[0] = fica[longe] = 1;
    while (fila.length) {
      const [i0, i1] = fila.pop(), p = c[i0], q = c[i1 % n];
      const dx = q[0] - p[0], dy = q[1] - p[1], L2 = dx * dx + dy * dy || 1e-12;
      let pior = tol, onde = -1;
      for (let i = i0 + 1; i < i1; i++) {
        const k = Math.min(1, Math.max(0, ((c[i][0] - p[0]) * dx + (c[i][1] - p[1]) * dy) / L2));
        const d = Math.hypot(p[0] + k * dx - c[i][0], p[1] + k * dy - c[i][1]);
        if (d > pior) { pior = d; onde = i; }
      }
      if (onde >= 0) { fica[onde] = 1; fila.push([i0, onde], [onde, i1]); }
    }
    return c.filter((_, i) => fica[i]);
  }

  function dentro([x, y], c) {
    let sim = false;
    for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
      if ((c[i][1] > y) !== (c[j][1] > y) && x < (c[j][0] - c[i][0]) * (y - c[i][1]) / (c[j][1] - c[i][1]) + c[i][0]) sim = !sim;
    }
    return sim;
  }

  /** Junta cada furo à menor área que o contém. */
  function areas(voltas) {
    const cheias = voltas.filter((c) => area(c) > 0).map((fora) => ({ fora, furos: [], tam: area(fora) }))
      .sort((p, q) => p.tam - q.tam);
    for (const furo of voltas.filter((c) => area(c) < 0)) {
      const dono = cheias.find((g) => g.tam > -area(furo) && dentro(furo[0], g.fora));
      if (dono) dono.furos.push(furo);
    }
    return cheias.map(({ fora, furos }) => ({ fora, furos }));
  }

  function circulo(cx, cy, raio, lados = 96) {
    // Os lados cortam caminho por dentro do arco; o raio cresce o bastante
    // para a área ser a do círculo pedido.
    const r = raio * Math.sqrt((2 * Math.PI / lados) / Math.sin(2 * Math.PI / lados));
    return Array.from({ length: lados }, (_, i) => {
      const t = 2 * Math.PI * i / lados;
      return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    });
  }

  // ------------------------------------------------------ Aumentar a área

  /** Uma linha da distância ao quadrado (envoltória de parábolas). */
  function _linha(f, n, sai, v, z) {
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s;
      do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * (q - p)); } while (s <= z[k] && --k >= 0);
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    for (let q = 0, i = 0; q < n; q++) { while (z[i + 1] < q) i++; sai[q] = (q - v[i]) ** 2 + f[v[i]]; }
  }

  /** Distância, em pontos, de cada casa até a casa marcada mais próxima. */
  function distancia(marcada, l, a) {
    const d = new Float64Array(l * a), m = Math.max(l, a);
    const f = new Float64Array(m), sai = new Float64Array(m), v = new Int32Array(m + 1), z = new Float64Array(m + 2);
    for (let x = 0; x < l; x++) {
      for (let y = 0; y < a; y++) f[y] = marcada[y * l + x] ? 0 : 1e9;
      _linha(f, a, sai, v, z);
      for (let y = 0; y < a; y++) d[y * l + x] = sai[y];
    }
    for (let y = 0; y < a; y++) {
      for (let x = 0; x < l; x++) f[x] = d[y * l + x];
      _linha(f, l, sai, v, z);
      for (let x = 0; x < l; x++) d[y * l + x] = Math.sqrt(sai[x]);
    }
    return d;
  }

  /**
   * Cresce o desenho `margem` pontos para todo lado e arredonda os cantos de
   * dentro com raio `raio` (cresce mais e volta).
   * @returns grade suave, pronta para contornos()
   */
  function crescer({ l, a, v }, margem, raio) {
    const cheia = new Uint8Array(l * a);
    for (let i = 0; i < cheia.length; i++) cheia[i] = v[i] >= 0.5 ? 1 : 0;
    const d = distancia(cheia, l, a);
    for (let i = 0; i < d.length; i++) cheia[i] = d[i] > margem + raio ? 1 : 0;   // agora marca o lado de fora
    const volta = distancia(cheia, l, a), sai = new Float64Array(l * a);
    // Meio ponto para cada lado da borda vira o degradê que contornos() lê.
    for (let i = 0; i < sai.length; i++) sai[i] = Math.min(1, Math.max(0, volta[i] - raio));
    return { l, a, v: sai };
  }

  // ----------------------------------------------------- Dividir em triângulos

  const _giro = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const _mesmo = (p, q) => p[0] === q[0] && p[1] === q[1];
  // Ponto em cima da linha conta como dentro. A tolerância é para a sujeira da
  // conta: num QR há centenas de cantos alinhados.
  const QUASE = 1e-9;
  const _noTriangulo = (p, a, b, c) => _giro(a, b, p) >= -QUASE && _giro(b, c, p) >= -QUASE && _giro(c, a, p) >= -QUASE;

  /** Liga um furo ao contorno por um corte, para sobrar uma volta só. */
  function _emendar(volta, furo, pts) {
    let m = 0;
    furo.forEach((id, i) => { if (pts[id][0] > pts[furo[m]][0]) m = i; });
    const M = pts[furo[m]];
    // Primeira parede à direita do ponto mais à direita do furo.
    let perto = Infinity, alvo = -1;
    for (let i = 0; i < volta.length; i++) {
      const p = pts[volta[i]], j = (i + 1) % volta.length, q = pts[volta[j]];
      if (p[1] > M[1] || q[1] < M[1] || p[1] === q[1]) continue;
      const x = p[0] + (q[0] - p[0]) * (M[1] - p[1]) / (q[1] - p[1]);
      if (x >= M[0] && x < perto) { perto = x; alvo = p[1] === M[1] ? i : q[1] === M[1] ? j : p[0] > q[0] ? i : j; }
    }
    if (alvo < 0) throw new Error("furo fora da peça");
    // Se algum canto tapa a vista até lá, o corte vai até ele. Quando a parede
    // já foi achada bem num canto, na mesma altura, não há o que tapar.
    const P = pts[volta[alvo]], I = [perto, M[1]];
    const [A, B, C] = P[1] < M[1] ? [M, P, I] : [M, I, P];
    let melhor = Infinity;
    if (P[1] !== M[1]) volta.forEach((id, i) => {
      const p = pts[id], ant = pts[volta[(i + volta.length - 1) % volta.length]], seg = pts[volta[(i + 1) % volta.length]];
      if (_mesmo(p, P) || p[0] < M[0] || _giro(ant, p, seg) >= 0 || !_noTriangulo(p, A, B, C)) return;
      const inclina = Math.abs(p[1] - M[1]) / (p[0] - M[0] || 1e-12);
      if (inclina < melhor) { melhor = inclina; alvo = i; }
    });
    // Canto que já recebeu outro furo aparece repetido na volta. Só serve a
    // cópia que enxerga este furo pelo lado de dentro.
    const T = pts[volta[alvo]], ve = volta.findIndex((id, i) => {
      if (!_mesmo(pts[id], T)) return false;
      const ant = pts[volta[(i + volta.length - 1) % volta.length]], seg = pts[volta[(i + 1) % volta.length]];
      const a = _giro(ant, T, M) > 0, b = _giro(T, seg, M) > 0;
      return _giro(ant, T, seg) > 0 ? a && b : a || b;
    });
    if (ve >= 0) alvo = ve;
    return [...volta.slice(0, alvo + 1), ...furo.slice(m), ...furo.slice(0, m + 1), ...volta.slice(alvo)];
  }

  /**
   * Divide uma área em triângulos cortando uma ponta de cada vez.
   * @returns {{pts:number[][], tri:number[][]}}
   */
  function triangular({ fora, furos }) {
    const pts = [...fora], idFuros = [];
    for (const f of furos) { idFuros.push(f.map((_, i) => pts.length + i)); pts.push(...f); }
    idFuros.sort((p, q) => Math.max(...q.map((i) => pts[i][0])) - Math.max(...p.map((i) => pts[i][0])));
    let volta = fora.map((_, i) => i);
    for (const f of idFuros) volta = _emendar(volta, f, pts);

    const tri = [];
    let i = 0, tentou = 0;
    while (volta.length > 3) {
      const n = volta.length;
      if (tentou > n) throw new Error("contorno se cruza");
      i %= n;
      const ia = volta[(i + n - 1) % n], ib = volta[i], ic = volta[(i + 1) % n];
      const A = pts[ia], B = pts[ib], C = pts[ic];
      let ponta = _giro(A, B, C) > QUASE;
      for (let k = 0; ponta && k < n; k++) {
        const p = pts[volta[k]];
        if (_mesmo(p, A) || _mesmo(p, B) || _mesmo(p, C)) continue;
        if (_noTriangulo(p, A, B, C)) ponta = false;
      }
      if (!ponta) { i++; tentou++; continue; }
      tri.push([ia, ib, ic]);
      volta.splice(i, 1);
      i++;                 // pular uma ponta espalha os cortes e evita leque
      tentou = 0;
    }
    tri.push(volta);
    return { pts, tri };
  }

  // ----------------------------------------------------------------- Malha

  /**
   * Sobe as áreas de z0 a z1 e fecha tampa, fundo e paredes.
   * @returns {{v:number[][], t:number[][]}} vértices e triângulos
   */
  function extrudar(lista, z0, z1) {
    const v = [], t = [];
    for (const g of lista) {
      const { pts, tri } = triangular(g), b = v.length, n = pts.length;
      for (const z of [z0, z1]) for (const p of pts) v.push([p[0], p[1], z]);
      for (const [p, q, r] of tri) t.push([b + p, b + r, b + q], [b + n + p, b + n + q, b + n + r]);
      let ini = b;
      for (const c of [g.fora, ...g.furos]) {
        c.forEach((_, i) => {
          const p = ini + i, q = ini + (i + 1) % c.length;
          t.push([p, q, q + n], [p, q + n, p + n]);
        });
        ini += c.length;
      }
    }
    return { v, t };
  }

  /** Várias cascas numa malha só. */
  function juntarMalhas(lista) {
    const v = [], t = [];
    for (const m of lista) {
      const b = v.length;
      for (const p of m.v) v.push(p);
      for (const [p, q, r] of m.t) t.push([b + p, b + q, b + r]);
    }
    return { v, t };
  }

  /** Troca o lado de fora pelo de dentro. */
  const virar = ({ v, t }) => ({ v, t: t.map(([p, q, r]) => [p, r, q]) });

  /** Gira um perfil [raio, z], de baixo para cima, em volta do eixo z. */
  function tornear(perfil, lados = 96) {
    const v = [], t = [], n = lados, topo = (perfil.length - 1) * n;
    for (const [raio, z] of perfil) for (const [x, y] of circulo(0, 0, raio, n)) v.push([x, y, z]);
    for (let k = 0; k < topo; k += n) for (let i = 0; i < n; i++) {
      const p = k + i, q = k + (i + 1) % n;
      t.push([p, q, q + n], [p, q + n, p + n]);
    }
    const baixo = v.length, cima = baixo + 1;
    v.push([0, 0, perfil[0][1]], [0, 0, perfil[perfil.length - 1][1]]);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; t.push([baixo, j, i], [cima, topo + i, topo + j]); }
    return { v, t };
  }

  /** Distância de um ponto até a borda mais próxima da área; 0 se está fora ou num furo. */
  function folga(p, lista) {
    const g = lista.find((x) => dentro(p, x.fora));
    if (!g || g.furos.some((f) => dentro(p, f))) return 0;
    let perto = Infinity;
    for (const c of [g.fora, ...g.furos]) c.forEach((a, i) => {
      const b = c[(i + 1) % c.length], dx = b[0] - a[0], dy = b[1] - a[1];
      const k = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      perto = Math.min(perto, Math.hypot(a[0] + k * dx - p[0], a[1] + k * dy - p[1]));
    });
    return perto;
  }

  /**
   * Confere a malha antes de virar arquivo: cada aresta usada uma vez em cada
   * sentido (fechada e com as faces para fora) e nenhum triângulo sem área.
   */
  function conferir({ v, t }) {
    const arestas = new Set(), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    let repetidas = 0, vazios = 0, volume = 0;
    for (const tr of t) {
      const [a, b, c] = tr.map((i) => v[i]);
      for (let i = 0; i < 3; i++) {
        const chave = tr[i] * v.length + tr[(i + 1) % 3];
        if (arestas.has(chave)) repetidas++;
        arestas.add(chave);
      }
      const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
      if (Math.hypot(...n) < 1e-9) vazios++;
      volume += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
    }
    let abertas = 0;
    for (const k of arestas) if (!arestas.has((k % v.length) * v.length + Math.floor(k / v.length))) abertas++;
    for (const p of v) p.forEach((x, i) => { min[i] = Math.min(min[i], x); max[i] = Math.max(max[i], x); });
    return { ok: t.length > 0 && !abertas && !repetidas && !vazios && volume > 0, abertas, repetidas, vazios, volume, min, max };
  }

  // ------------------------------------------------------- Traço e vão finos

  /**
   * Mede a espessura do traço (por dentro da letra) e o vão (por fora, entre
   * letras ou dentro do "e"). De pontos ao longo da borda sai um raio reto;
   * vale a parede que ele encontra, se ela estiver de frente. Quina não conta,
   * e ponta afiada só conta se o trecho fino passar de `minimo` mm.
   * @returns {{traco:number, vao:number, finos:(limite:number)=>number[][]}}
   */
  function medir(lista, passo = 0.2, minimo = 0.5) {
    const paredes = [];
    for (const g of lista) for (const c of [g.fora, ...g.furos]) c.forEach((p, i) => {
      const q = c[(i + 1) % c.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L > 1e-6) paredes.push({ p, q, L, nx: (q[1] - p[1]) / L, ny: (p[0] - q[0]) / L });   // n aponta para fora
    });
    const medidas = { traco: [], vao: [] };
    for (const w of paredes) {
      const n = Math.max(1, Math.round(w.L / passo));
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n, x = w.p[0] + (w.q[0] - w.p[0]) * f, y = w.p[1] + (w.q[1] - w.p[1]) * f;
        for (const [oque, s] of [["traco", -1], ["vao", 1]]) {
          const dx = w.nx * s, dy = w.ny * s;
          let perto = Infinity, bate = null;
          for (const o of paredes) {
            if (o === w) continue;
            const ex = o.q[0] - o.p[0], ey = o.q[1] - o.p[1], det = ex * dy - ey * dx;
            if (Math.abs(det) < 1e-12) continue;
            const ax = o.p[0] - x, ay = o.p[1] - y;
            const d = (ex * ay - ey * ax) / det, u = (dx * ay - dy * ax) / det;
            if (d > 1e-6 && d < perto && u >= 0 && u <= 1) { perto = d; bate = o; }
          }
          if (bate && bate.nx * w.nx + bate.ny * w.ny < -0.9) {
            medidas[oque].push({ mm: perto, trecho: w.L / n, em: [x + dx * perto / 2, y + dy * perto / 2] });
          }
        }
      }
    }
    // O menor valor que se mantém por pelo menos `minimo` mm de borda.
    const menor = (m) => {
      let soma = 0;
      for (const x of m.sort((p, q) => p.mm - q.mm)) { soma += x.trecho; if (soma >= minimo) return x.mm; }
      return Infinity;
    };
    const traco = menor(medidas.traco), vao = menor(medidas.vao);
    return {
      traco, vao,
      finos: (limite) => [[traco, medidas.traco], [vao, medidas.vao]]
        .flatMap(([m, todas]) => (m < limite ? todas.filter((x) => x.mm < limite).map((x) => x.em) : [])),
    };
  }

  // ------------------------------------------------------------- Desenho 2D

  /** As áreas como caminho de SVG (y para baixo), para a prévia. */
  function caminho(lista) {
    const n = (x) => String(Math.round(x * 1000) / 1000);
    return lista.flatMap((g) => [g.fora, ...g.furos])
      .map((c) => `M${c.map(([x, y]) => `${n(x)} ${n(-y)}`).join("L")}Z`).join("");
  }

  function mover(lista, dx, dy) {
    const m = (c) => c.map(([x, y]) => [x + dx, y + dy]);
    return lista.map((g) => ({ fora: m(g.fora), furos: g.furos.map(m) }));
  }

  function caixa(lista) {
    const c = [Infinity, Infinity, -Infinity, -Infinity];
    for (const g of lista) for (const [x, y] of g.fora) {
      c[0] = Math.min(c[0], x); c[1] = Math.min(c[1], y); c[2] = Math.max(c[2], x); c[3] = Math.max(c[3], y);
    }
    return c;
  }

  return { contornos, area, simplificar, areas, circulo, distancia, crescer, triangular, extrudar, juntarMalhas, virar, tornear, folga, conferir, medir, caminho, mover, caixa };
})();
