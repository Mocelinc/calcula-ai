/* =========================================================================
   Calcula.AI — criar/regras.js
   Regras de "Criar", sem desenho: ler a lista de nomes, dar um nome de
   arquivo que o Windows aceita, dizer se a letra ficou fina para o bico e
   que caracteres uma fonte tem. Puro: sem DOM e sem storage.
   ========================================================================= */

const Criar = (() => {

  /** Mais que isso numa lista só é engano de colagem, e travaria o celular. */
  const MAX_NOMES = 100;
  const MAX_LETRAS = 40;

  /** Medidas de partida do chaveiro, em mm. */
  const PADRAO = {
    altura: 12,        // altura da letra maiúscula
    logo: 25,          // maior lado da logo
    larguraMax: 90,    // peça inteira, com a argola
    base: 2,           // espessura da placa
    relevo: 1,         // quanto o nome sobe da placa
    contorno: 2.5,     // quanto a placa passa das letras
    furo: 4.2,
    parede: 2.5,       // material em volta do furo
  };

  const FAIXAS = {
    altura: [4, 60], logo: [8, 150], larguraMax: [30, 170], base: [0.8, 20],
    relevo: [0.4, 4], contorno: [1.2, 8], furo: [2, 10],
  };

  /** Duas linhas do bico, o mínimo para um traço sair inteiro. */
  const LIMITES = { "0.2": 0.44, "0.4": 0.84 };

  function _entre(v, min, max, padrao) {
    const n = parseFloat(String(v ?? "").replace(",", "."));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
  }

  /** Campo vazio ou fora da faixa nunca chega ao desenho. */
  function medidas(m = {}) {
    const r = { ...PADRAO };
    for (const k in FAIXAS) r[k] = _entre(m[k], ...FAIXAS[k], PADRAO[k]);
    return r;
  }

  /** Limite de cada bico; o que a pessoa ajustou vale mais que o de partida. */
  function limite(bico, ajustes = {}) {
    return _entre(ajustes[bico], 0.1, 3, LIMITES[bico]);
  }

  // ---------------------------------------------------------------- Lista

  /**
   * Um nome por linha. Linha em branco não conta; espaço sobrando e
   * caractere invisível, comuns em texto colado, saem.
   * @returns {{nomes:string[], repetidos:string[], longos:string[], cortados:number}}
   */
  function lerLista(texto) {
    const todos = String(texto || "").split(/\r\n|\r|\n|\u2028|\u2029/)
      .map((l) => l.normalize("NFC").replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad]/g, "")
        .replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim())
      .filter(Boolean);
    const longos = todos.filter((n) => [...n].length > MAX_LETRAS);
    const bons = todos.filter((n) => [...n].length <= MAX_LETRAS);
    const nomes = bons.slice(0, MAX_NOMES);
    const repetidos = [...new Set(nomes.filter((n, i) => nomes.indexOf(n) !== i))];
    return { nomes, repetidos, longos, cortados: bons.length - nomes.length };
  }

  /** Tira o que o Windows recusa: \ / : * ? " < > |, e ponto ou espaço no fim. */
  function nomeSeguro(nome) {
    return String(nome).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").replace(/[. ]+$/, "").trim() || "sem nome";
  }

  /**
   * Um arquivo por nome, sem um apagar o outro. O Windows não separa "Ana"
   * de "ANA", então a comparação é em minúsculas.
   */
  function nomesDeArquivo(nomes, prefixo = "Chaveiro - ", fim = ".3mf") {
    const usados = new Set();
    return nomes.map((nome) => {
      const base = prefixo + nomeSeguro(nome);
      let livre = base;
      for (let i = 2; usados.has(livre.toLowerCase()); i++) livre = `${base} (${i})`;
      usados.add(livre.toLowerCase());
      return livre + fim;
    });
  }

  // ----------------------------------------------------------- Letra fina

  /**
   * Compara o traço e o vão mais finos com o limite do bico.
   * @param {{traco:number, vao:number, altura:number, largura:number}} peca
   *   traco e vao em mm; altura é a da letra; largura é a da peça inteira
   * @returns {null | {traco:boolean, vao:boolean, altura:number, largura:number}}
   *   null se está bom; senão, o que está fino e o tamanho que resolve
   */
  function letraFina(peca, limiteMm) {
    const folga = 0.005;     // abaixo da precisão do desenho
    const traco = peca.traco < limiteMm - folga, vao = peca.vao < limiteMm - folga;
    if (!traco && !vao) return null;
    const cresce = limiteMm / Math.max(0.01, Math.min(peca.traco, peca.vao));
    return { traco, vao, altura: Math.ceil(peca.altura * cresce * 2) / 2, largura: Math.ceil(peca.largura * cresce) };
  }

  // ---------------------------------------------------------------- Fonte

  /**
   * Quais caracteres uma fonte TrueType tem, lidos da tabela "cmap" dela.
   * Sem isso, o navegador troca em silêncio a letra que falta pela de outra
   * fonte, e o arquivo sai com um desenho que ninguém escolheu.
   * @param {ArrayBuffer} dados arquivo .ttf
   * @returns {Set<number>} códigos Unicode
   */
  function caracteresDaFonte(dados) {
    const v = new DataView(dados), tem = new Set();
    let cmap = 0;
    for (let i = 0; i < v.getUint16(4); i++) {
      if (v.getUint32(12 + 16 * i) === 0x636d6170) cmap = v.getUint32(20 + 16 * i);
    }
    if (!cmap) return tem;
    for (let i = 0; i < v.getUint16(cmap + 2); i++) {
      const t = cmap + v.getUint32(cmap + 8 + 8 * i);
      if (v.getUint16(t) !== 4) continue;
      const x2 = v.getUint16(t + 6);
      for (let s = 0; s < x2; s += 2) {
        const ate = v.getUint16(t + 14 + s), de = v.getUint16(t + 16 + x2 + s);
        const soma = v.getUint16(t + 16 + 2 * x2 + s), onde = t + 16 + 3 * x2 + s, salto = v.getUint16(onde);
        for (let c = de; c <= ate && c < 0xffff; c++) {
          const g = salto ? v.getUint16(onde + salto + 2 * (c - de)) : (c + soma) & 0xffff;
          if (g) tem.add(c);
        }
      }
    }
    return tem;
  }

  /** O que falta na fonte para escrever o nome, sem repetir. */
  function faltam(nome, tem) {
    return [...new Set([...nome].filter((c) => c !== " " && !tem.has(c.codePointAt(0))))];
  }

  return { PADRAO, FAIXAS, LIMITES, MAX_NOMES, MAX_LETRAS, medidas, limite, lerLista, nomeSeguro, nomesDeArquivo, letraFina, caracteresDaFonte, faltam };
})();
