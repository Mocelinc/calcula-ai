/* =========================================================================
   Calcula.AI — criar/montagem.js
   Do desenho às peças que vão para a mesa: o vão da tag NFC, o cabo de
   encaixe do carimbo, o pé da placa de mesa e o arquivo final. Tudo sai sem
   precisar de suporte. Puro: sem DOM e sem storage.
   ========================================================================= */

const Montagem = (() => {

  const MESA = 172;      // mm úteis na mesa de 180 da A1 mini
  const ENTRE = 8;       // espaço entre as peças na mesa

  /** Erro com texto pronto para mostrar na tela. */
  const recusar = (texto) => Object.assign(new Error(texto), { paraPessoa: true });

  const quadro = (l, a, cx = 0, cy = 0) => [[cx - l / 2, cy - a / 2], [cx + l / 2, cy - a / 2], [cx + l / 2, cy + a / 2], [cx - l / 2, cy + a / 2]];
  const comFuro = (areas, furo) => areas.map((g, i) => (i ? g : { fora: g.fora, furos: [...g.furos, [...furo].reverse()] }));

  // ------------------------------------------------------------- Tag NFC

  /**
   * Onde o vão cabe, o mais perto possível do centro da peça.
   * @returns {{x:number, y:number}}
   */
  function lugarDaTag(peca, raio) {
    const precisa = raio + 1, l = peca.largura / 2, a = peca.comprimento / 2;
    let melhor = null, maior = 0;
    for (let y = -Math.floor(a); y <= a; y++) for (let x = -Math.floor(l); x <= l; x++) {
      const longe = Math.hypot(x, y);
      if (melhor && longe >= melhor.longe) continue;
      const folga = Forma.folga([x, y], peca.placa);
      if (folga > maior) maior = folga;
      if (folga >= precisa) melhor = { x, y, longe };
    }
    if (!melhor) {
      const largura = Math.ceil(peca.largura * precisa / Math.max(1, maior));
      throw recusar(`A tag não cabe nesta peça. Aumente a largura para uns ${largura} mm ou use uma tag menor.`);
    }
    return { x: melhor.x, y: melhor.y };
  }

  // -------------------------------------------------------- Cabo e pé

  /** Pino quadrado: não gira, e o lado diminui em carimbo pequeno. */
  function encaixe(peca) {
    return { lado: Math.min(10, Math.floor(Math.min(peca.largura, peca.comprimento) - 4)), fundo: Math.min(6, peca.base - 2) };
  }

  /** O bloco com o buraco do pino embaixo. A boca é mais larga: a primeira camada sempre esparrama. */
  function blocoComEncaixe(peca, folga) {
    const { lado, fundo } = encaixe(peca), furo = (sobra) => quadro(lado + 2 * folga + sobra, lado + 2 * folga + sobra);
    return Forma.juntarMalhas([
      Forma.extrudar(comFuro(peca.placa, furo(0.6)), 0, 0.4),
      Forma.extrudar(comFuro(peca.placa, furo(0)), 0.4, fundo),
      Forma.extrudar(peca.placa, fundo, peca.base),
    ]);
  }

  /** Impresso de cabeça para baixo: o lado da palma na mesa e o pino para cima. */
  function cabo(peca) {
    const { lado, fundo } = encaixe(peca);
    return { nome: "Cabo", l: 22, a: 22, malha: Forma.juntarMalhas([
      Forma.tornear([[9, 0], [11, 2], [11, 12], [8.5, 18], [8.5, 28]]),
      Forma.extrudar([{ fora: quadro(lado, lado), furos: [] }], 26, 28 + fundo - 0.4),
    ]) };
  }

  const PE_FUNDO = 8;    // quanto a placa entra no pé

  function pe(peca, folga) {
    const l = Math.round(Math.min(110, peca.largura * 0.7)), a = Math.round(Math.max(30, peca.comprimento * 0.35));
    const vao = peca.base + 2 * folga, aba = (a - vao) / 2, cy = (vao + aba) / 2;
    return { nome: "Pé", l, a, malha: Forma.juntarMalhas([
      Forma.extrudar([{ fora: quadro(l, a), furos: [] }], 0, 3),
      Forma.extrudar([{ fora: quadro(l, aba, 0, cy), furos: [] }, { fora: quadro(l, aba, 0, -cy), furos: [] }], 3, 3 + PE_FUNDO),
    ]) };
  }

  // ------------------------------------------------------------- Arquivo

  function _conferida(nome, malha) {
    if (!Forma.conferir(malha).ok) throw new Error(`malha aberta em ${nome}`);
    return malha;
  }

  /** As partes da peça principal, conferidas. Malha com defeito para aqui e não vira arquivo. */
  function partes(peca) {
    let placa;
    if (peca.cabo) placa = blocoComEncaixe(peca, peca.folga);
    else {
      placa = Forma.extrudar(peca.placa, 0, peca.base);
      if (peca.tag) {
        const { x, y, raio, z0, z1 } = peca.tag;
        // Uma casca virada para dentro é um vão fechado.
        placa = Forma.juntarMalhas([placa, Forma.virar(Forma.extrudar([{ fora: Forma.circulo(x, y, raio), furos: [] }], z0, z1))]);
      }
    }
    return [
      { nome: "Placa", filamento: 1, malha: _conferida("Placa", placa) },
      { nome: "Desenho", filamento: peca.umaCor ? 1 : 2, malha: _conferida("Desenho", Forma.extrudar(peca.letras, peca.base, peca.base + peca.relevo)) },
    ];
  }

  /** A peça e o que a acompanha, com o lugar de cada uma na mesa. */
  function naMesa(peca) {
    const extra = peca.cabo ? cabo(peca) : peca.pe ? pe(peca, peca.folga) : null;
    const lista = [{ nome: peca.nome, partes: partes(peca), x: 90, y: 90 }];
    if (!extra) return lista;
    _conferida(extra.nome, extra.malha);
    const l = peca.largura, a = peca.comprimento, junto = { nome: extra.nome, partes: [{ nome: extra.nome, filamento: 1, malha: extra.malha }], x: 90, y: 90 };
    if (a + ENTRE + extra.a <= MESA && Math.max(l, extra.l) <= MESA) {
      lista[0].y = 90 + (ENTRE + extra.a) / 2;
      junto.y = 90 - (ENTRE + a) / 2;
    } else if (l + ENTRE + extra.l <= MESA && Math.max(a, extra.a) <= MESA) {
      lista[0].x = 90 - (ENTRE + extra.l) / 2;
      junto.x = 90 + (ENTRE + l) / 2;
    } else throw recusar(`Não cabe na mesa junto com ${peca.cabo ? "o cabo" : "o pé"}. Diminua um pouco a peça.`);
    return [...lista, junto];
  }

  /** @returns {Promise<Uint8Array>} o .3mf */
  async function arquivo(peca) {
    return Arquivo3D.tresMF(peca.nome, naMesa(peca), peca.tag ? peca.tag.pausa : null);
  }

  return { PE_FUNDO, recusar, lugarDaTag, partes, naMesa, arquivo };
})();
