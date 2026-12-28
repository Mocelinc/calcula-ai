/* =========================================================================
   Calcula.AI — base/sincronia.js
   Como juntar os dados de dois aparelhos sem perder nada. Módulo puro: não
   toca na tela, no localStorage nem na rede; recebe listas, devolve listas.

   A ideia é a do Git. Cada aparelho lembra a "base": como a coleção estava
   na última conversa com o servidor. Comparando a base com o que está aqui
   e com o que está lá, dá para saber quem mudou o quê, item por item e
   campo por campo, sem depender do relógio de ninguém.
   ========================================================================= */

const Sincronia = (() => {

  /** Texto único para um valor, sem depender da ordem dos campos. */
  function texto(v) {
    if (Array.isArray(v)) return `[${v.map((x) => texto(x === undefined ? null : x)).join(",")}]`;
    if (v && typeof v === "object") {
      return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort()
        .map((k) => `${JSON.stringify(k)}:${texto(v[k])}`).join(",")}}`;
    }
    return JSON.stringify(v === undefined ? null : v);
  }

  function igual(a, b) { return texto(a) === texto(b); }

  const porId = (lista) => new Map((lista || []).map((x) => [x.id, x]));

  /** Campo que mudou aqui vale o daqui; o resto vale o do servidor. */
  function juntarCampos(base, aqui, la) {
    const b = base || {};
    const saida = {};
    for (const campo of new Set([...Object.keys(la), ...Object.keys(aqui)])) {
      const valor = igual(aqui[campo], b[campo]) ? la[campo] : aqui[campo];
      if (valor !== undefined) saida[campo] = valor;
    }
    return saida;
  }

  function juntarListas(base, aqui, la) {
    const b = porId(base), a = porId(aqui), l = porId(la);
    const saida = [];
    // A ordem do servidor manda; o que só existe aqui vai para o fim. Assim
    // os aparelhos chegam à mesma lista e param de se corrigir.
    for (const [id, item] of l) {
      if (a.has(id)) saida.push(juntarCampos(b.get(id), a.get(id), item));
      else if (!b.has(id)) saida.push(item);                    // novo, veio do outro
      else if (!igual(b.get(id), item)) saida.push(item);       // apaguei, mas lá foi editado: fica
    }
    for (const [id, item] of a) {
      if (l.has(id)) continue;
      if (!b.has(id)) saida.push(item);                         // novo, nasceu aqui
      else if (!igual(b.get(id), item)) saida.push(item);       // lá apagaram, mas eu editei: fica
    }
    return saida;
  }

  /** Junta as três versões de uma coleção (lista de itens ou objeto simples). */
  function juntar(base, aqui, la) {
    return Array.isArray(la) ? juntarListas(base, aqui, la) : juntarCampos(base, aqui, la);
  }

  /**
   * Primeira conversa deste aparelho com o servidor: ainda não existe base.
   * @param {string} modo
   *   "servidor" — tudo daqui já tinha subido: vale o que está lá.
   *   "juntar"   — aparelho novo: o servidor vale, mas o que nasceu aqui entra.
   *   "aqui"     — há edição daqui que não subiu: em empate, vale a daqui.
   * @param {Array} exemplos itens de fábrica, que nunca devem ir para o servidor
   */
  function primeiroContato(aqui, la, modo, exemplos) {
    if (modo === "servidor" || !Array.isArray(la)) return la;
    const meus = porId((aqui || []).filter((x) => !(exemplos || []).some((e) => igual(e, x))));
    const saida = la.map((item) => {
      const meu = meus.get(item.id);
      return meu && modo === "aqui" ? { ...item, ...meu } : item;
    });
    const deLa = porId(la);
    for (const [id, item] of meus) if (!deLa.has(id)) saida.push(item);
    return saida;
  }

  return { igual, juntar, primeiroContato };
})();
