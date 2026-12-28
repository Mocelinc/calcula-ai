/* =========================================================================
   Calcula.AI — base/formato.js
   Como cada tipo de valor aparece na tela. Puro: recebe valor, devolve texto.
   ========================================================================= */

const Formato = (() => {

  function moeda(valor) {
    const n = Number.isFinite(valor) ? valor : 0;
    return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  /** Peso com uma casa, sem zero à toa: 12,5 g. */
  function gramas(g) {
    const n = Number.isFinite(g) ? g : 0;
    return `${(Math.round(n * 10) / 10).toString().replace(".", ",")} g`;
  }

  /** Peso arredondado, para listas: 158 g. */
  function gramasInteiras(g) { return `${g.toFixed(0)} g`; }

  /** Recebe gramas, mostra quilos: 1,25 kg. */
  function quilos(g) { return `${(g / 1000).toFixed(2).replace(".", ",")} kg`; }

  function pct(v) { return `${v.toFixed(0)}%`; }

  function tempo(horasDecimais) {
    const totalMin = Math.round(Math.max(0, horasDecimais) * 60);
    return `${Math.floor(totalMin / 60)}h ${totalMin % 60}min`;
  }

  /** De aaaa-mm-dd para dd/mm. */
  function diaMes(iso) {
    if (!iso) return "—";
    const [, m, d] = iso.split("-");
    return `${d}/${m}`;
  }

  /** De aaaa-mm-dd para dd/mm/aa. */
  function diaMesAno(iso) {
    if (!iso) return "";
    return `${diaMes(iso)}/${iso.slice(2, 4)}`;
  }

  /** "1 peça", "2 peças". */
  function plural(n, palavra) { return `${n} ${palavra}${n === 1 ? "" : "s"}`; }

  /** Para comparar nomes digitados: "Água" e "agua" são a mesma coisa. */
  function semAcento(t) { return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); }

  return { moeda, gramas, gramasInteiras, quilos, pct, tempo, diaMes, diaMesAno, plural, semAcento };
})();
