/* =========================================================================
   Calcula.AI — filamentos/regras.js
   Regras do rolo de filamento: custo por grama, saldo e aviso de término.
   Puro: sem DOM e sem storage. O saldo nunca é digitado — é o peso inicial
   menos o que as impressões registradas consumiram.
   ========================================================================= */

const Filamentos = (() => {

  /** Aceita lista de rolos ou Map já pronto — os dois aparecem por aqui. */
  function mapaDeRolos(rolos) {
    if (rolos instanceof Map) return rolos;
    if (rolos && rolos.id) return new Map([[rolos.id, rolos]]);   // um rolo só
    return new Map((rolos || []).map((r) => [r.id, r]));
  }

  function custoPorGrama(rolo) {
    const peso = Contas.num(rolo && rolo.pesoInicialG);
    return peso > 0 ? Contas.num(rolo.custoTotal) / peso : 0;
  }

  function custoPorKg(rolo) { return custoPorGrama(rolo) * 1000; }

  /** Quantas gramas já saíram deste rolo, somando todos os registros. */
  function consumoDoRolo(roloId, registros) {
    return (registros || []).reduce((soma, reg) => {
      return soma + Impressoes.gramasDoRolo(reg, roloId);
    }, 0);
  }

  /**
   * Situação completa de um rolo: quanto sobrou, em que faixa está e,
   * quando dá para estimar, em quantos dias acaba no ritmo atual. É aqui,
   * e só aqui, que se decide se um rolo pede atenção.
   */
  function estadoDoRolo(rolo, registros, config) {
    const cfg = config || {};
    const limite = Contas.num(cfg.limiteEstoqueBaixoPct) || 20;
    const inicial = Contas.num(rolo.pesoInicialG);
    const usado = consumoDoRolo(rolo.id, registros);
    const restante = Math.max(0, inicial - usado);
    const pct = inicial > 0 ? (restante / inicial) * 100 : 0;

    let status = "ok";
    if (restante <= 0) status = "esgotado";
    else if (pct <= limite) status = "baixo";

    // Ritmo de consumo: gramas por dia desde a compra (ou desde o primeiro uso).
    const usos = (registros || [])
      .filter((r) => r.data && Impressoes.filamentosDe(r).some((f) => f.roloId === rolo.id))
      .map((r) => r.data).sort();
    const inicio = rolo.dataCompra || usos[0] || "";
    let consumoDiarioG = 0;
    let diasRestantes = null;
    if (inicio && usado > 0) {
      const dias = Math.max(1, Math.round((Date.now() - new Date(inicio + "T00:00:00").getTime()) / 86400000));
      consumoDiarioG = usado / dias;
      if (consumoDiarioG > 0) diasRestantes = Math.floor(restante / consumoDiarioG);
    }

    const acabando = diasRestantes !== null && diasRestantes <= cfg.alertaTerminoDias;
    const custoG = custoPorGrama(rolo);

    return { inicial, usado, restante, pct, status, consumoDiarioG, diasRestantes,
             acabando, pedeAtencao: status !== "ok" || acabando,
             custoG, custoKg: custoPorKg(rolo), valorRestante: restante * custoG };
  }

  return { mapaDeRolos, custoPorGrama, custoPorKg, consumoDoRolo, estadoDoRolo };
})();
