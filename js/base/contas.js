/* =========================================================================
   Calcula.AI — base/contas.js
   Contas pequenas que mais de um assunto usa. Puro: sem DOM e sem storage.
   ========================================================================= */

const Contas = (() => {

  /** Texto ou número vira número; o que não der para ler vira 0. */
  function num(v) { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; }

  /** Quantidade de um lançamento: nunca menos que 1. */
  function quantidade(item) { return Math.max(1, num(item.qtd)); }

  /** Quanto do preço é lucro, em %. Sem preço, não há margem. */
  function margem(preco, lucro) { return preco > 0 ? (lucro / preco) * 100 : 0; }

  /** Datas em texto (aaaa-mm-dd) comparam certo sem virar Date. */
  function dentroDoPeriodo(data, de, ate) {
    if (!data) return false;
    if (de && data < de) return false;
    if (ate && data > ate) return false;
    return true;
  }

  return { num, quantidade, margem, dentroDoPeriodo };
})();
