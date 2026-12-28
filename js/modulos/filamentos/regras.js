/* =========================================================================
   Calcula.AI — filamentos/regras.js
   Regras do rolo de filamento: custo por grama, extrato, saldo, aviso de
   término, tipos de filamento e qual rolo sugerir.
   Puro: sem DOM e sem storage. O saldo nunca é digitado: é a soma do extrato
   (compra, impressões, falhas, acertos e o que foi desfeito). O extrato não
   fica guardado, ele é montado dos registros. Assim não existem dois números
   que possam discordar.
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
   * Tudo que entrou e saiu do rolo, do mais antigo para o mais novo. O que foi
   * desfeito continua aqui, com o movimento contrário logo ao lado.
   * @param {Array} acertos movimentos guardados: balança e "acabou"
   * @returns {Array<{tipo, gramas, data, item}>} item é o registro ou o acerto
   */
  function extrato(rolo, registros, acertos) {
    const linhas = [{ tipo: "compra", gramas: Contas.num(rolo.pesoInicialG), data: rolo.dataCompra || "", item: rolo }];
    const por = (tipo, gramas, item) => {
      if (!gramas) return;
      linhas.push({ tipo, gramas, data: item.data || "", item });
      if (item.desfeitoEm) linhas.push({ tipo: "desfeito", gramas: -gramas, data: item.desfeitoEm, item });
    };
    (registros || []).forEach((r) => por(r.tipo === "falha" ? "falha" : "impressao", -Impressoes.gramasLancadas(r, rolo.id), r));
    (acertos || []).filter((m) => m.roloId === rolo.id).forEach((m) => por(m.motivo, Contas.num(m.gramas), m));
    const [compra, ...resto] = linhas;
    return [compra, ...resto.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0))];
  }

  /**
   * Situação completa de um rolo: quanto sobrou, em que faixa está e,
   * quando dá para estimar, em quantos dias acaba no ritmo atual. É aqui,
   * e só aqui, que se decide se um rolo pede atenção.
   * "saldo" pode ser negativo (gastou mais do que tinha: hora de pesar);
   * "restante" é o que dá para usar, e para em zero.
   */
  function estadoDoRolo(rolo, registros, config, acertos) {
    const cfg = config || {};
    const limite = Contas.num(cfg.limiteEstoqueBaixoPct) || 20;
    const inicial = Contas.num(rolo.pesoInicialG);
    const usado = consumoDoRolo(rolo.id, registros);
    const linhas = extrato(rolo, registros, acertos);
    // Some um resto de 0,0000001 g que a conta com vírgula deixa.
    const saldo = Math.round(linhas.reduce((s, l) => s + l.gramas, 0) * 1e6) / 1e6;
    const restante = Math.max(0, saldo);
    const pct = inicial > 0 ? (restante / inicial) * 100 : 0;
    const guardado = rolo.ativo === false;

    let status = "ok";
    if (restante <= 0) status = "esgotado";
    else if (pct <= limite) status = "baixo";

    // Ritmo de consumo: gramas por dia desde a compra (ou desde o primeiro uso).
    const usos = (registros || [])
      .filter((r) => r.data && Impressoes.vale(r) && Impressoes.filamentosDe(r).some((f) => f.roloId === rolo.id))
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

    return { inicial, usado, saldo, restante, pct, status, consumoDiarioG, diasRestantes,
             situacao: guardado ? "acabou" : linhas.length > 1 ? "em uso" : "fechado",
             acabando, pedeAtencao: !guardado && (status !== "ok" || acabando),
             custoG, custoKg: custoPorKg(rolo), valorRestante: restante * custoG };
  }

  // ----------------------------------------------------------- Código e tipo

  const CODIGO = /^(P\d{1,4})\b\s*/i;

  /** Código do rolo (P01). Os primeiros nasceram escritos no nome. */
  function codigoDe(rolo) {
    const m = CODIGO.exec(rolo.nome || "");
    return rolo.codigo || (m ? m[1].toUpperCase() : "");
  }

  /** Os próximos códigos livres, na sequência dos que já existem. */
  function proximosCodigos(rolos, quantos) {
    const maior = Math.max(0, ...(rolos || []).map((r) => Contas.num(codigoDe(r).slice(1))));
    return Array.from({ length: quantos }, (_, i) => `P${String(maior + 1 + i).padStart(2, "0")}`);
  }

  /** Nome sem o código: "P01 Voolt3D Preto" → "Voolt3D Preto". */
  function nomeDoTipo(rolo) { return (rolo.nome || "").replace(CODIGO, "") || rolo.nome || ""; }

  /** Mesma marca, material e cor = mesmo tipo, escrito de que jeito for. */
  function chaveDoTipo(rolo) { return [rolo.marca, rolo.material, rolo.cor].map(Formato.semAcento).join("|"); }

  /**
   * Tipos de filamento que você já teve, cada um representado pelo rolo
   * comprado por último: é dele que saem preço, peso e fornecedor.
   */
  function tipos(rolos) {
    const mapa = new Map();
    (rolos || []).forEach((r) => {
      const atual = mapa.get(chaveDoTipo(r));
      if (!atual || (r.dataCompra || "") >= (atual.dataCompra || "")) mapa.set(chaveDoTipo(r), r);
    });
    return [...mapa.values()].sort((a, b) => nomeDoTipo(a).localeCompare(nomeDoTipo(b), "pt-BR"));
  }

  /** Rolos novos iguais a um modelo, prontos para gravar. */
  function comprar(modelo, codigos, { preco, data }) {
    return codigos.map((codigo) => ({
      codigo, nome: `${codigo} ${nomeDoTipo(modelo)}`,
      material: modelo.material || "", cor: modelo.cor || "", marca: modelo.marca || "",
      pesoInicialG: Contas.num(modelo.pesoInicialG), custoTotal: Math.max(0, Contas.num(preco)),
      dataCompra: data, fornecedor: modelo.fornecedor || "", ativo: true,
    }));
  }

  /**
   * O que comprar. Junta os rolos de mesmo material e cor, de qualquer marca:
   * se o preto de uma marca acaba e há outro fechado, não falta preto. Filamento
   * que acabou só entra se foi usado nos últimos 90 dias, ou se um pedido pede.
   * @param {function} estado rolo → estadoDoRolo
   * @param {string} hoje aaaa-mm-dd
   * @param {Array} [daFila] o que os pedidos vão gastar, de Pedidos.filamentoDaFila
   * @returns {Array<{nome, naFila, restante, diasRestantes, preco, fornecedor}>} o mais urgente primeiro;
   *   nome, preço e fornecedor são os do último rolo comprado
   */
  function paraComprar(rolos, registros, estado, config, hoje, daFila) {
    const cfg = config || {};
    const limite = Contas.num(cfg.limiteEstoqueBaixoPct) || 20;
    const corte = new Date(new Date(`${hoje}T00:00:00Z`).getTime() - 90 * 86400000).toISOString().slice(0, 10);
    const grupos = new Map();
    (rolos || []).forEach((r) => {
      const chave = [r.material, r.cor].map(Formato.semAcento).join("|");
      // Sem material nem cor não dá para dizer que dois rolos são iguais.
      const grupo = chave === "|" ? r.id : chave;
      grupos.set(grupo, [...(grupos.get(grupo) || []), r]);
    });
    const pedem = new Map((daFila || []).map((t) => [t.chave, t.precisa]));
    return [...grupos].map(([chave, grupo]) => {
      const ativos = grupo.filter((r) => r.ativo !== false).map(estado);
      const restante = ativos.reduce((s, e) => s + e.restante, 0);
      const porDia = ativos.reduce((s, e) => s + e.consumoDiarioG, 0);
      const ultimo = grupo.reduce((a, r) => ((r.dataCompra || "") >= (a.dataCompra || "") ? r : a));
      const cheio = Contas.num(ultimo.pesoInicialG);
      const diasRestantes = porDia > 0 ? Math.floor(restante / porDia) : null;
      const usado = (registros || []).some((reg) => reg.data >= corte && grupo.some((r) => Impressoes.gramasDoRolo(reg, r.id) > 0));
      const naFila = pedem.get(chave) || 0;
      const falta = naFila > restante || (ativos.length
        ? restante <= cheio * limite / 100 || (diasRestantes !== null && diasRestantes <= Contas.num(cfg.alertaTerminoDias))
        : usado);
      return { falta, nome: nomeDoTipo(ultimo), naFila, restante, diasRestantes, preco: Contas.num(ultimo.custoTotal), fornecedor: ultimo.fornecedor || "" };
    }).filter((g) => g.falta).map(({ falta, ...g }) => g).sort((a, b) => a.restante - b.restante);
  }

  // ------------------------------------------------------- Sugestão e balança

  /**
   * Rolo para gastar tantas gramas do mesmo filamento. Fica com o de sempre se
   * ele der conta; senão, procura outro de mesmo material e cor, de preferência
   * da mesma marca, já aberto e com menos sobra. Nenhum serve: devolve o de sempre.
   * @param {function} estado rolo → estadoDoRolo
   */
  function escolherRolo(roloId, gramas, rolos, estado) {
    const deSempre = (rolos || []).find((r) => r.id === roloId);
    if (!deSempre) return "";
    const serve = (r) => r.ativo !== false && estado(r).saldo >= gramas;
    if (serve(deSempre)) return deSempre.id;
    const t = Formato.semAcento;
    const iguais = rolos.filter((r) => serve(r) && t(r.material) === t(deSempre.material) && t(r.cor) === t(deSempre.cor))
      .map((r) => ({ r, marca: t(r.marca) === t(deSempre.marca) ? 0 : 1, aberto: estado(r).situacao === "em uso" ? 0 : 1, saldo: estado(r).saldo }))
      .sort((a, b) => a.marca - b.marca || a.aberto - b.aberto || a.saldo - b.saldo);
    if (iguais.length) return iguais[0].r.id;
    return deSempre.ativo === false ? "" : deSempre.id;
  }

  /** Balança: o que há de filamento e quanto falta para o saldo bater. */
  function acertoPorPeso(saldo, pesoNaBalanca, carretel) {
    const filamento = Contas.num(pesoNaBalanca) - Contas.num(carretel);
    return { filamento, diferenca: Math.round((filamento - saldo) * 100) / 100 };
  }

  /** Nome do campo, nos ajustes do negócio, com o peso do carretel vazio da marca. */
  function campoDoCarretel(rolo) { return `carretel_${Formato.semAcento(rolo.marca) || "sem marca"}`; }

  return { mapaDeRolos, custoPorGrama, custoPorKg, consumoDoRolo, extrato, estadoDoRolo,
           codigoDe, proximosCodigos, nomeDoTipo, chaveDoTipo, tipos, comprar, paraComprar,
           escolherRolo, acertoPorPeso, campoDoCarretel };
})();
