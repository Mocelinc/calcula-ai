/* =========================================================================
   Calcula.AI — pedidos/regras.js
   Regras do pedido: situação, o que falta imprimir, o que falta receber, a
   fila de impressão, a entrega e o texto do orçamento. Puro: sem DOM e sem
   storage.

   Só três coisas são guardadas no pedido como situação, porque só a pessoa
   sabe: "orcamento", "aprovado" e "cancelado". Imprimindo, pronto e entregue
   são contas feitas a partir das impressões e das entregas registradas. Assim
   o pedido nunca diz uma coisa e o estoque outra.

   Como um pedido anda:
     imprimir  cria um lote de peças prontas (registro "guardado") do pedido;
     entregar  tira peças dos lotes e cria as vendas, com o preço combinado;
     receber   cria um pagamento, que é separado da entrega.
   ========================================================================= */

const Pedidos = (() => {
  const num = Contas.num;
  const centavos = (v) => Math.round(num(v) * 100) / 100;

  const ROTULO = { orcamento: "Orçamento", aprovado: "Aprovado", imprimindo: "Imprimindo", pronto: "Pronto", entregue: "Entregue", cancelado: "Cancelado" };

  // --------------------------------------------------------------- Clientes

  /** O cliente com este nome, escrito com ou sem acento e maiúscula. */
  function acharCliente(nome, clientes) {
    const n = Formato.semAcento(nome);
    return n ? (clientes || []).find((c) => Formato.semAcento(c.nome) === n) : undefined;
  }

  /**
   * Código para um cliente novo. Sai do nome: se os dois aparelhos cadastrarem
   * "Ana" sem internet, os dois chegam ao mesmo código e vira um cliente só.
   * @returns {string} vazio quando o código já é de outro cliente
   */
  function codigoDoCliente(nome, clientes) {
    const codigo = `cli-${Formato.semAcento(nome).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)}`;
    return codigo === "cli-" || (clientes || []).some((c) => c.id === codigo) ? "" : codigo;
  }

  /** O registro ou pedido é deste cliente? Sem código, vale o nome. */
  function ehDoCliente(item, cliente) {
    return item.clienteId ? item.clienteId === cliente.id
      : Boolean(item.cliente) && Formato.semAcento(item.cliente) === Formato.semAcento(cliente.nome);
  }

  // ----------------------------------------------------------------- Valor

  function soma(pedido) { return centavos((pedido.itens || []).reduce((s, i) => s + num(i.precoUnit) * Contas.quantidade(i), 0)); }

  /** O valor combinado, se houver; senão, a soma dos itens. */
  function total(pedido) {
    const v = pedido.valorCombinado;
    return v === undefined || v === null || v === "" ? soma(pedido) : centavos(v);
  }

  /**
   * Preço de cada peça na venda. Fechou os itens de R$ 60 por R$ 50? Cada peça
   * leva a sua parte, e as vendas do pedido somam exatamente R$ 50.
   */
  function precoDaPeca(pedido, item) {
    const s = soma(pedido), t = total(pedido);
    if (s === t) return num(item.precoUnit);
    if (s > 0) return num(item.precoUnit) * t / s;
    return t / pedido.itens.reduce((n, i) => n + Contas.quantidade(i), 0);
  }

  const doPedido = (id) => (x) => x.pedidoId === id && !x.desfeitoEm;

  function recebido(pedidoId, pagamentos) {
    return centavos((pagamentos || []).filter(doPedido(pedidoId)).reduce((s, p) => s + num(p.valor), 0));
  }

  /**
   * As vendas de pedido ganham o pagamento a partir do que o pedido recebeu:
   * a primeira entrega é quitada primeiro. As outras vendas passam iguais.
   */
  function comPagamentos(registros, pagamentos) {
    const sobra = new Map();
    const quitado = new Map();
    (registros || []).filter((r) => r.pedidoId && r.tipo === "venda" && !r.desfeitoEm)
      .sort((a, b) => (a.data === b.data ? (a.id < b.id ? -1 : 1) : a.data < b.data ? -1 : 1))
      .forEach((r) => {
        if (!sobra.has(r.pedidoId)) sobra.set(r.pedidoId, recebido(r.pedidoId, pagamentos));
        const valor = num(r.precoUnit) * Contas.quantidade(r);
        const parte = Math.min(valor, sobra.get(r.pedidoId));
        sobra.set(r.pedidoId, sobra.get(r.pedidoId) - parte);
        quitado.set(r.id, { statusPagamento: valor - parte < 0.005 ? "pago" : parte > 0.005 ? "parcial" : "pendente", valorRecebido: parte });
      });
    return (registros || []).map((r) => (quitado.has(r.id) ? { ...r, ...quitado.get(r.id) } : r));
  }

  // -------------------------------------------------------------- Situação

  /** Prazo primeiro (sem prazo vai para o fim); depois, o mais antigo. */
  function porPrazo(a, b) {
    const pa = a.prazo || "9999", pb = b.prazo || "9999";
    if (pa !== pb) return pa < pb ? -1 : 1;
    return (a.criadoEm || "") < (b.criadoEm || "") ? -1 : (a.criadoEm || "") > (b.criadoEm || "") ? 1 : a.id < b.id ? -1 : 1;
  }

  /**
   * Como está cada pedido. Todos juntos, porque peça pronta sem dono é
   * oferecida primeiro a quem tem o prazo mais curto.
   * @returns {Map<string, {pedido, situacao, itens, total, recebido, receber, aMais}>}
   *   itens: [{item, qtd, entregues, prontas, doEstoque, falta, lotes: [{lote, qtd}]}]
   */
  function situacoes(pedidos, registros, pagamentos) {
    const saidas = Impressoes.saidasDosLotes(registros);
    const lotes = (registros || []).filter((r) => r.tipo === "guardado" && Impressoes.vale(r))
      .map((lote) => ({ lote, resta: Math.max(0, Impressoes.restaNoLote(lote, saidas)) }))
      .filter((l) => l.resta > 0)
      .sort((a, b) => (a.lote.data < b.lote.data ? -1 : a.lote.data > b.lote.data ? 1 : 0));
    const entregues = new Map();
    (registros || []).filter((r) => r.pedidoId && r.origemId && Impressoes.vale(r)).forEach((r) => {
      const chave = `${r.pedidoId} ${r.itemId}`;
      entregues.set(chave, (entregues.get(chave) || 0) + Contas.quantidade(r));
    });

    const estados = new Map();
    const abertos = [];
    [...(pedidos || [])].sort(porPrazo).forEach((pedido) => {
      const itens = (pedido.itens || []).map((item) => {
        const qtd = Contas.quantidade(item), ja = entregues.get(`${pedido.id} ${item.id}`) || 0;
        return { item, qtd, entregues: ja, prontas: 0, doEstoque: 0, falta: Math.max(0, qtd - ja), lotes: [] };
      });
      const t = total(pedido), pago = recebido(pedido.id, pagamentos);
      const e = { pedido, itens, total: t, recebido: pago, receber: Math.max(0, centavos(t - pago)), aMais: Math.max(0, centavos(pago - t)) };
      estados.set(pedido.id, e);
      if (pedido.situacao === "aprovado") abertos.push(e);
    });

    const pegar = (i, l) => {
      const n = Math.min(i.falta, l.resta);
      if (n <= 0) return 0;
      i.falta -= n; i.prontas += n; l.resta -= n;
      i.lotes.push({ lote: l.lote, qtd: n });
      return n;
    };
    // Primeiro cada pedido fica com o que foi impresso para ele…
    abertos.forEach((e) => e.itens.forEach((i) => lotes
      .filter((l) => l.lote.pedidoId === e.pedido.id && l.lote.itemId === i.item.id).forEach((l) => pegar(i, l))));
    // …e só o que sobrou, sem nome nem detalhe de ninguém, serve para os outros.
    abertos.forEach((e) => e.itens.filter((i) => i.item.produtoId && !i.item.detalhe).forEach((i) => lotes
      .filter((l) => l.lote.produtoId === i.item.produtoId && !l.lote.detalhe).forEach((l) => { i.doEstoque += pegar(i, l); })));

    estados.forEach((e) => { e.situacao = situacao(e); });
    return estados;
  }

  function situacao({ pedido, itens }) {
    if (pedido.situacao !== "aprovado") return pedido.situacao === "cancelado" ? "cancelado" : "orcamento";
    if (itens.length && itens.every((i) => i.entregues >= i.qtd)) return "entregue";
    if (itens.length && itens.every((i) => i.falta <= 0)) return "pronto";
    return pedido.comecouEm || itens.some((i) => i.entregues + i.prontas > 0) ? "imprimindo" : "aprovado";
  }

  /** Aprovado e ainda não entregue por inteiro. */
  function emAberto(e) { return ["aprovado", "imprimindo", "pronto"].includes(e.situacao); }

  /** Dias até o prazo: negativo é atraso, null é sem prazo. */
  function diasAte(prazo, hoje) {
    if (!prazo) return null;
    return Math.round((Date.parse(`${prazo}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / 86400000);
  }

  /** O que pede entrega: atrasado, com prazo em até 3 dias ou já pronto. */
  function paraEntregar(estados, hoje) {
    return [...estados.values()].filter(emAberto).map((e) => ({ ...e, dias: diasAte(e.pedido.prazo, hoje) }))
      .filter((e) => e.situacao === "pronto" || (e.dias !== null && e.dias <= 3));
  }

  // --------------------------------------------------------------- Entrega

  /** O mesmo toque em dois aparelhos cai no mesmo código: não vende duas vezes. */
  function codigoDaVenda(pedidoId, itemId, loteId, ja) {
    const curto = [pedidoId, itemId, loteId].map((x) => String(x).replace(/^[a-z]+-/i, "")).join("-");
    const codigo = `ent-${curto}-${ja}`;
    return codigo.length <= 64 && /^[A-Za-z0-9_-]+$/.test(codigo) ? codigo : "";
  }

  /**
   * As vendas que uma entrega cria, tirando as peças dos lotes já separados.
   * @param {object} e situação do pedido, de situacoes()
   * @param {Object} quantas itemId → peças entregues agora
   * @returns {Array<{id, dados}>} id vazio: quem grava escolhe um
   */
  function vendasDaEntrega(e, quantas, data, rolos) {
    const vendas = [];
    e.itens.forEach((i) => {
      let faltam = Math.min(i.prontas, Math.max(0, Math.round(num(quantas[i.item.id]))));
      let ja = i.entregues;
      i.lotes.forEach(({ lote, qtd }) => {
        const n = Math.min(qtd, faltam);
        if (n <= 0) return;
        faltam -= n;
        vendas.push({
          id: codigoDaVenda(e.pedido.id, i.item.id, lote.id, ja),
          dados: { ...Impressoes.vendaDoLote(lote, { data, qtd: n, precoUnit: precoDaPeca(e.pedido, i.item), cliente: e.pedido.cliente, clienteId: e.pedido.clienteId }, rolos),
                   pedidoId: e.pedido.id, itemId: i.item.id },
        });
        ja += n;
      });
    });
    return vendas;
  }

  /** Mudou o preço de um pedido com entrega feita: as vendas dele acompanham. */
  function vendasParaAcertar(pedido, registros) {
    return (registros || []).filter((r) => r.tipo === "venda" && doPedido(pedido.id)(r)).map((r) => {
      const item = (pedido.itens || []).find((i) => i.id === r.itemId);
      const preco = item ? precoDaPeca(pedido, item) : num(r.precoUnit);
      return Math.abs(preco - num(r.precoUnit)) > 1e-9 ? { id: r.id, precoUnit: preco } : null;
    }).filter(Boolean);
  }

  // ------------------------------------------------------------------ Fila

  /** Quanto uma peça do item gasta: do produto; sem ele, do próprio item. */
  function gasto(item, produto, registros) {
    if (produto) return { filamentos: Impressoes.receita(produto, registros), tempoMin: num(produto.tempoMin), bico: produto.bico || "" };
    const filamentos = Array.isArray(item.filamentos) && item.filamentos.length ? item.filamentos
      : num(item.pesoG) > 0 ? [{ roloId: "", pesoUnitG: num(item.pesoG) }] : [];
    return { filamentos, tempoMin: num(item.tempoMin), bico: "" };
  }

  const tipoDoRolo = (r) => [r.material, r.cor].map(Formato.semAcento).join("|");

  /**
   * O que falta imprimir, na ordem sugerida: primeiro o prazo e, no mesmo
   * prazo, junta o que usa a mesma cor e o mesmo bico da impressão anterior.
   * O que a pessoa moveu à mão fica onde ela pôs; pedido novo entra pelo prazo.
   */
  function fila(estados, { produtos, registros, rolos }) {
    const mapaP = new Map((produtos || []).map((p) => [p.id, p]));
    const mapaR = Filamentos.mapaDeRolos(rolos);
    const resto = [...estados.values()].filter((e) => e.pedido.situacao === "aprovado").sort((a, b) => porPrazo(a.pedido, b.pedido))
      .flatMap((e) => e.itens.filter((i) => i.falta > 0).map((i) => {
        const g = gasto(i.item, mapaP.get(i.item.produtoId), registros);
        const maior = g.filamentos.reduce((a, f) => (!a || num(f.pesoUnitG) > num(a.pesoUnitG) ? f : a), null);
        const rolo = maior && mapaR.get(maior.roloId);
        return {
          pedido: e.pedido, item: i.item, falta: i.falta, prazo: e.pedido.prazo || "",
          filamentos: g.filamentos.map((f) => ({ roloId: f.roloId, gramas: num(f.pesoUnitG) * i.falta })),
          minutos: g.tempoMin * i.falta, grupo: rolo ? `${tipoDoRolo(rolo)}|${g.bico}` : "",
          mao: e.pedido.fila ? e.pedido.fila[i.item.id] : undefined,
        };
      }));

    const linhas = [];
    while (resto.length) {
      const anterior = linhas[linhas.length - 1];
      const igual = anterior && anterior.grupo ? resto.findIndex((l) => l.prazo === resto[0].prazo && l.grupo === anterior.grupo) : -1;
      linhas.push(resto.splice(Math.max(0, igual), 1)[0]);
    }

    const naMao = linhas.filter((l) => l.mao !== undefined).sort((a, b) => a.mao - b.mao);
    if (!naMao.length) return linhas;
    linhas.filter((l) => l.mao === undefined).forEach((l) => {
      const antes = naMao.findIndex((x) => (x.prazo || "9999") > (l.prazo || "9999"));
      naMao.splice(antes < 0 ? naMao.length : antes, 0, l);
    });
    return naMao;
  }

  /**
   * Muda uma linha de lugar.
   * @returns {Object} pedidoId → posições novas, só dos pedidos que mudaram
   */
  function moverNaFila(linhas, de, para) {
    if (de < 0 || para < 0 || de >= linhas.length || para >= linhas.length) return {};
    const nova = [...linhas];
    nova.splice(para, 0, nova.splice(de, 1)[0]);
    const posicoes = {}, antigas = {};
    nova.forEach((l, i) => {
      posicoes[l.pedido.id] = { ...posicoes[l.pedido.id], [l.item.id]: i + 1 };
      antigas[l.pedido.id] = l.pedido.fila;
    });
    return Object.fromEntries(Object.entries(posicoes).filter(([id, p]) => !Sincronia.igual(p, antigas[id])));
  }

  /**
   * O filamento dá para a fila inteira? Soma por material e cor, juntando
   * todos os rolos em uso, de qualquer marca.
   * @param {function} saldoDe rolo → gramas que restam nele
   * @returns {{tipos: Array<{chave, nome, precisa, tem, falta}>, semGramas: number}}
   *   semGramas: itens que ninguém sabe quanto gastam, ou de qual rolo
   */
  function filamentoDaFila(linhas, rolos, saldoDe) {
    const mapa = Filamentos.mapaDeRolos(rolos);
    const tipos = new Map();
    let semGramas = 0;
    linhas.forEach((l) => {
      if (!l.filamentos.length || l.filamentos.some((f) => !mapa.has(f.roloId))) semGramas++;
      l.filamentos.forEach((f) => {
        const r = mapa.get(f.roloId);
        if (!r) return;
        const chave = tipoDoRolo(r) === "|" ? r.id : tipoDoRolo(r);
        const t = tipos.get(chave) || { chave, nome: [r.material, r.cor].filter(Boolean).join(" ") || r.nome, precisa: 0, tem: 0 };
        t.precisa += f.gramas;
        tipos.set(chave, t);
      });
    });
    mapa.forEach((r) => {
      const t = tipos.get(tipoDoRolo(r) === "|" ? r.id : tipoDoRolo(r));
      if (t && r.ativo !== false) t.tem += Math.max(0, saldoDe(r));
    });
    return { tipos: [...tipos.values()].map((t) => ({ ...t, falta: Math.max(0, t.precisa - t.tem) })).sort((a, b) => b.falta - a.falta), semGramas };
  }

  // ------------------------------------------------------------- Orçamento

  /** O texto que vai para o cliente. Só o que ele precisa saber. */
  function textoDoOrcamento(pedido) {
    const itens = pedido.itens || [];
    const linhas = [`*Orçamento${pedido.cliente ? ` para ${pedido.cliente}` : ""}*`, ""];
    itens.forEach((i) => {
      const qtd = Contas.quantidade(i), preco = num(i.precoUnit);
      linhas.push(`${qtd}x ${i.nome || "Peça"}${i.detalhe ? ` (${i.detalhe})` : ""}` +
        (preco > 0 ? `: ${Formato.moeda(preco * qtd)}${qtd > 1 ? ` (${Formato.moeda(preco)} cada)` : ""}` : ""));
    });
    linhas.push("", `*Total: ${Formato.moeda(total(pedido))}*`);
    if (pedido.prazo) linhas.push(`Entrega: ${Formato.diaMesAno(pedido.prazo)}`);
    if (pedido.formaPagamento) linhas.push(`Pagamento: ${pedido.formaPagamento}`);
    return linhas.join("\n");
  }

  return { ROTULO, acharCliente, codigoDoCliente, ehDoCliente, soma, total, precoDaPeca, recebido, comPagamentos,
           situacoes, emAberto, diasAte, paraEntregar, vendasDaEntrega, vendasParaAcertar,
           gasto, fila, moverNaFila, filamentoDaFila, textoDoOrcamento };
})();
