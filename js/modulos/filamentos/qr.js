/* =========================================================================
   Calcula.AI — filamentos/qr.js
   Desenha um QR code sem biblioteca. Só o que a etiqueta do rolo e
   a placa da tela Criar precisam: texto comum, até 180 letras, com correção de
   erro média (nível M).
   Puro: recebe o texto, devolve a grade ou o SVG.
   ========================================================================= */

const QR = (() => {

  /** Por versão (1 a 9): bytes de correção por bloco e bytes de dados de cada bloco. */
  const TAMANHOS = [[10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]],
    [18, [31, 31, 31, 31]], [22, [38, 38, 39, 39]], [22, [36, 36, 36, 37, 37]]];
  const cabe = ([, blocos]) => blocos.reduce((a, b) => a + b);

  // Contas no corpo GF(256), a base da correção de erro.
  const EXP = [], LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x & 128 ? (x << 1) ^ 0x11d : x << 1; }
  const vezes = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

  function correcao(dados, quantos) {
    let gerador = [1];
    for (let i = 0; i < quantos; i++) {
      gerador = [...gerador, 0].map((v, j) => v ^ (j ? vezes(gerador[j - 1], EXP[i]) : 0));
    }
    const resto = [...dados, ...Array(quantos).fill(0)];
    for (let i = 0; i < dados.length; i++) {
      const f = resto[i];
      gerador.forEach((g, j) => { resto[i + j] ^= vezes(g, f); });
    }
    return resto.slice(dados.length);
  }

  /** Os bytes do texto, com preenchimento e correção, na ordem de desenhar. */
  function montarBytes(bytes, tamanho) {
    const [ecc, blocos] = tamanho, total = cabe(tamanho);
    let bits = "0100" + bytes.length.toString(2).padStart(8, "0") + bytes.map((b) => b.toString(2).padStart(8, "0")).join("");
    bits += "0".repeat(Math.min(4, total * 8 - bits.length));
    bits += "0".repeat((8 - (bits.length % 8)) % 8);
    const dados = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
    for (let i = 0; dados.length < total; i++) dados.push(i % 2 ? 0x11 : 0xec);
    let lidos = 0;
    const partes = blocos.map((n) => dados.slice(lidos, lidos += n));
    const erros = partes.map((p) => correcao(p, ecc));
    const intercalar = (listas) => listas[listas.length - 1].flatMap((_, i) => listas.filter((l) => i < l.length).map((l) => l[i]));
    return [...intercalar(partes), ...intercalar(erros)];
  }

  const MASCARAS = [
    (l, c) => (l + c) % 2 === 0, (l) => l % 2 === 0, (l, c) => c % 3 === 0, (l, c) => (l + c) % 3 === 0,
    (l, c) => (Math.floor(l / 2) + Math.floor(c / 3)) % 2 === 0, (l, c) => ((l * c) % 2) + ((l * c) % 3) === 0,
    (l, c) => (((l * c) % 2) + ((l * c) % 3)) % 2 === 0, (l, c) => (((l + c) % 2) + ((l * c) % 3)) % 2 === 0,
  ];

  /** Os 15 bits que dizem o nível de correção e a máscara. */
  function formato(mascara) {
    const dados = mascara;           // nível M = 00
    let resto = dados << 10;
    for (let i = 14; i >= 10; i--) if (resto & (1 << i)) resto ^= 0x537 << (i - 10);
    return ((dados << 10) | resto) ^ 0x5412;
  }

  /** Quanto a grade atrapalha a leitura: sequências, blocos, falsos cantos e excesso de preto. */
  function nota(g) {
    const n = g.length;
    let soma = 0, pretos = 0;
    const linhas = [...g.map((l) => l.map(Number).join("")), ...g.map((_, c) => g.map((l) => Number(l[c])).join(""))];
    for (const l of linhas) {
      for (const m of l.match(/0{5,}|1{5,}/g) || []) soma += m.length - 2;
      for (let i = 0; i + 11 <= n; i++) if (["10111010000", "00001011101"].includes(l.substr(i, 11))) soma += 40;
    }
    for (let l = 0; l < n; l++) for (let c = 0; c < n; c++) {
      if (g[l][c]) pretos++;
      if (l && c && g[l][c] === g[l - 1][c] && g[l][c] === g[l][c - 1] && g[l][c] === g[l - 1][c - 1]) soma += 3;
    }
    return soma + Math.floor(Math.abs((pretos * 100) / (n * n) - 50) / 5) * 10;
  }

  /** @returns {boolean[][]} true = quadradinho preto */
  function grade(texto) {
    const bytes = [...new TextEncoder().encode(texto)];
    const v = TAMANHOS.findIndex((t) => bytes.length + 2 <= cabe(t));
    if (v < 0) throw new Error("texto grande demais para o QR");
    const n = 21 + v * 4;
    const base = Array.from({ length: n }, () => Array(n).fill(null));   // null = lugar de dados
    const por = (l, c, valor) => { if (l >= 0 && c >= 0 && l < n && c < n) base[l][c] = valor; };

    for (const [l0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {            // os três cantos
      for (let l = -1; l < 8; l++) for (let c = -1; c < 8; c++) {
        const anel = Math.max(Math.abs(l - 3), Math.abs(c - 3));
        por(l0 + l, c0 + c, anel === 3 || anel < 2);
      }
    }
    const marcas = v < 6 ? (v ? [n - 7] : []) : [6, (n - 1) / 2, n - 7];   // centros dos quadradinhos de alinhar
    for (const l0 of marcas) for (const c0 of marcas) {
      if ((l0 === 6 && c0 !== marcas[1]) || (c0 === 6 && l0 !== marcas[1])) continue;     // lugar dos cantos grandes
      for (let l = -2; l < 3; l++) for (let c = -2; c < 3; c++) por(l0 + l, c0 + c, Math.max(Math.abs(l), Math.abs(c)) !== 1);
    }
    if (v >= 6) {                                                        // da versão 7 em diante o número dela vai escrito
      let resto = (v + 1) << 12;
      for (let i = 17; i >= 12; i--) if (resto & (1 << i)) resto ^= 0x1f25 << (i - 12);
      const escrito = ((v + 1) << 12) | resto;
      for (let i = 0; i < 18; i++) {
        const l = Math.floor(i / 3), c = n - 11 + (i % 3), bit = Boolean((escrito >> i) & 1);
        por(l, c, bit);
        por(c, l, bit);
      }
    }
    for (let i = 8; i < n - 8; i++) { base[6][i] = i % 2 === 0; base[i][6] = i % 2 === 0; }

    const porFormato = (g, mascara) => {
      const bits = formato(mascara);
      const bit = (i) => Boolean((bits >> i) & 1);
      for (let i = 0; i < 15; i++) {
        const l = i < 6 ? i : i < 8 ? i + 1 : n - 15 + i;                  // ao lado da coluna 8
        const c = i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i;                  // ao longo da linha 8
        g[l][8] = bit(i);
        g[8][c] = bit(i);
      }
      g[n - 8][8] = true;
    };
    porFormato(base, 0);                                                   // só para reservar o lugar

    const bits = montarBytes(bytes, TAMANHOS[v]).map((b) => b.toString(2).padStart(8, "0")).join("");
    const lugares = [];
    for (let c = n - 1, sobe = true; c > 0; c -= 2, sobe = !sobe) {
      if (c === 6) c--;
      for (let i = 0; i < n; i++) for (const cc of [c, c - 1]) {
        const l = sobe ? n - 1 - i : i;
        if (base[l][cc] === null) lugares.push([l, cc]);
      }
    }
    const opcoes = MASCARAS.map((mascara, m) => {
      const g = base.map((l) => [...l]);
      lugares.forEach(([l, c], i) => { g[l][c] = (bits[i] === "1") !== mascara(l, c); });
      porFormato(g, m);
      return g;
    });
    return opcoes.reduce((a, b) => (nota(b) < nota(a) ? b : a));
  }

  /** SVG preto no branco, com a margem que o leitor exige. */
  function svg(texto) {
    const g = grade(texto);
    const n = g.length + 8;
    const d = g.flatMap((linha, l) => linha.map((v, c) => (v ? `M${c + 4} ${l + 4}h1v1h-1z` : ""))).join("");
    return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
  }

  return { grade, svg };
})();
