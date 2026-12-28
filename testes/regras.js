/* =========================================================================
   Calcula.AI — testes/regras.js
   Testes das regras puras: custo, saldo de rolo, lucro e a junção dos dados
   de dois aparelhos. Abra testes/index.html no navegador para rodar.
   Não toca no localStorage nem no servidor.
   ========================================================================= */

const resultados = [];
function teste(nome, fn) {
  try { fn(); resultados.push({ nome, ok: true }); }
  catch (err) { resultados.push({ nome, ok: false, erro: err.message }); }
}
function igual(veio, esperado, oque = "") {
  if (!Sincronia.igual(veio, esperado)) {
    throw new Error(`${oque} esperava ${JSON.stringify(esperado)}, veio ${JSON.stringify(veio)}`);
  }
}
function perto(veio, esperado, oque = "") {
  if (!(Math.abs(veio - esperado) < 1e-9)) throw new Error(`${oque} esperava ${esperado}, veio ${veio}`);
}

// ------------------------------------------------------------------ Custo
// Contas feitas à mão: 100 g a R$ 100/kg = 10; 55 W por 10 h a R$ 1/kWh = 0,55;
// máquina de R$ 2.600 em 8.000 h, por 10 h = 3,25.

const PECA = {
  materiais: [{ nome: "PLA", pesoG: 100, precoKg: 100 }], tempoHoras: 10, potenciaW: 55,
  valorCompraMaquina: 2600, vidaUtilHoras: 8000, valorKwh: 1, markupPct: 100,
};

teste("custo: filamento, energia e depreciação", () => {
  const r = Calculator.calcular(PECA);
  perto(r.custoFilamento, 10); perto(r.custoEnergia, 0.55); perto(r.custoDepreciacao, 3.25);
  perto(r.custoAjustado, 13.8); perto(r.precoSugerido, 27.6); perto(r.lucroUnitario, 13.8);
});
teste("custo: duas cores com preços diferentes", () => {
  const r = Calculator.calcular({ materiais: [{ pesoG: 50, precoKg: 100 }, { pesoG: 10, precoKg: 150 }] });
  perto(r.custoFilamento, 6.5); perto(r.pesoPorPecaG, 60);
});
teste("custo: lote divide a mesa, mas a embalagem é por peça", () => {
  const r = Calculator.calcular({ ...PECA, quantidade: 10, modoLote: true, custoEmbalagem: 1 });
  perto(r.custoAjustado, 2.38); perto(r.custoTotalQtd, 23.8); perto(r.tempoPorPecaH, 1);
});
teste("custo: mão de obra, extras e reserva para falha", () => {
  const r = Calculator.calcular({ materiais: [{ pesoG: 100, precoKg: 100 }], prepMinutos: 30, valorHoraTrabalho: 20, custosExtras: 5, taxaFalhaPct: 10 });
  perto(r.custoBase, 25); perto(r.custoAjustado, 27.5);
});
teste("custo: valores vazios ou negativos não geram número estranho", () => {
  perto(Calculator.calcular({}).precoFinal, 0);
  perto(Calculator.calcular({ materiais: [{ pesoG: -5, precoKg: 100 }], tempoHoras: -1, quantidade: 0 }).precoFinal, 0);
});

// ---------------------------------------------------------- Rolo e lucro

const ROLO = { id: "r1", pesoInicialG: 1000, custoTotal: 100 };
const VENDA = { id: "v1", data: "2026-10-10", tipo: "venda", filamentos: [{ roloId: "r1", pesoUnitG: 50 }], qtd: 2, custoUnit: 8, precoUnit: 20, statusPagamento: "pago" };

teste("rolo: saldo é o peso inicial menos o que as impressões gastaram", () => {
  const e = Filamentos.estadoDoRolo(ROLO, [VENDA, { ...VENDA, id: "v2", tipo: "pessoal", qtd: 1 }], {});
  perto(e.usado, 150); perto(e.restante, 850); igual(e.status, "ok");
});
teste("rolo: excluir a impressão devolve o filamento", () => {
  perto(Filamentos.estadoDoRolo(ROLO, [], {}).restante, 1000);
});
teste("rolo: aviso de estoque baixo no limite escolhido", () => {
  igual(Filamentos.estadoDoRolo(ROLO, [{ ...VENDA, qtd: 16 }], { limiteEstoqueBaixoPct: 20 }).status, "baixo");
  igual(Filamentos.estadoDoRolo(ROLO, [{ ...VENDA, qtd: 15 }], { limiteEstoqueBaixoPct: 20 }).status, "ok");
});
teste("rolo: registro antigo, de um filamento só, ainda conta", () => {
  perto(Filamentos.consumoDoRolo("r1", [{ roloId: "r1", pesoUnitG: 30, qtd: 2 }]), 60);
});
teste("venda: lucro usa o custo guardado e não muda com o preço do rolo", () => {
  const antes = Impressoes.totaisDoRegistro(VENDA, [ROLO]);
  const depois = Impressoes.totaisDoRegistro(VENDA, [{ ...ROLO, custoTotal: 300 }]);
  perto(antes.lucro, 24); perto(depois.lucro, 24); perto(antes.margem, 60);
});
teste("uso pessoal gasta filamento, mas não vira faturamento", () => {
  const i = Resultados.indicadores([{ ...VENDA, tipo: "pessoal" }], [], [ROLO], "2026-10-01", "2026-10-31");
  perto(i.faturamento, 0); perto(i.lucroVendas, 0); perto(i.pessoal.pesoG, 100);
});

teste("rolo: pede atenção quando o saldo está baixo ou o fim está perto", () => {
  const e = (cfg) => Filamentos.estadoDoRolo({ ...ROLO, dataCompra: "2026-10-01" }, [VENDA], cfg);
  igual(e({ limiteEstoqueBaixoPct: 20, alertaTerminoDias: 1 }).pedeAtencao, false);
  igual(e({ limiteEstoqueBaixoPct: 95, alertaTerminoDias: 1 }).pedeAtencao, true);
  igual(e({ limiteEstoqueBaixoPct: 20, alertaTerminoDias: 999999 }).pedeAtencao, true);
  perto(e({}).valorRestante, 90);
});
teste("despesa: quantidade vazia vale 1", () => {
  perto(Resultados.totalDaDespesa({ valorUnit: 12.5, qtd: 3 }), 37.5);
  perto(Resultados.totalDaDespesa({ valorUnit: 12.5 }), 12.5);
});
teste("margem: sobre o preço, e zero quando não há preço", () => {
  perto(Contas.margem(20, 12), 60); perto(Contas.margem(0, -5), 0);
});
teste("formato: quilos, datas e plural", () => {
  igual([Formato.quilos(1250), Formato.gramas(12.54), Formato.tempo(1.75)], ["1,25 kg", "12,5 g", "1h 45min"]);
  igual([Formato.diaMes("2026-12-09"), Formato.diaMes(""), Formato.diaMesAno("2026-12-09")], ["09/12", "—", "09/12/26"]);
  igual([Formato.plural(1, "dia"), Formato.plural(2, "dia")], ["1 dia", "2 dias"]);
});

// ------------------------------------------------ Juntar dois aparelhos

const A = { id: "a", nome: "A", preco: 10 }, B = { id: "b", nome: "B", preco: 20 }, C = { id: "c", nome: "C" }, D = { id: "d", nome: "D" };
const J = Sincronia.juntar;

teste("juntar: vendas lançadas nos dois aparelhos ficam as duas", () => igual(J([A], [A, C], [A, D]), [A, D, C]));
teste("juntar: ninguém mexeu, nada muda", () => igual(J([A, B], [A, B], [A, B]), [A, B]));
teste("juntar: excluído aqui some; excluído lá some", () => {
  igual(J([A, B], [B], [A, B]), [B]);
  igual(J([A, B], [A, B], [A]), [A]);
});
teste("juntar: excluído de um lado e editado do outro, a edição fica", () => {
  const A2 = { ...A, preco: 11 };
  igual(J([A], [], [A2]), [A2]);
  igual(J([A], [A2], []), [A2]);
});
teste("juntar: campos diferentes do mesmo item valem os dois", () => {
  igual(J([A], [{ ...A, preco: 15 }], [{ ...A, nome: "A novo" }]), [{ id: "a", nome: "A novo", preco: 15 }]);
});
teste("juntar: mesmo campo nos dois lados, vale quem chegou por último", () => {
  igual(J([A], [{ ...A, preco: 15 }], [{ ...A, preco: 12 }]), [{ ...A, preco: 15 }]);
});
teste("juntar: campo novo e campo retirado", () => {
  igual(J([A], [{ ...A, obs: "x" }], [A]), [{ ...A, obs: "x" }]);
  igual(J([A], [{ id: "a", nome: "A" }], [A]), [{ id: "a", nome: "A" }]);
});
teste("juntar: ajustes, cada campo por si", () => {
  igual(J({ kwh: 1, markup: 100 }, { kwh: 2, markup: 100 }, { kwh: 1, markup: 50 }), { kwh: 2, markup: 50 });
});
teste("juntar: a ordem do servidor vale, então os aparelhos param de se corrigir", () => {
  const la = [B, A];
  const aqui = J([A, B], [A, B], la);
  igual(aqui, la);
  igual(J(la, aqui, la), la);
});
teste("juntar: ordem dos campos não conta como mudança", () => {
  igual(Sincronia.igual({ a: 1, b: [{ c: 2, d: 3 }] }, { b: [{ d: 3, c: 2 }], a: 1 }), true);
  igual(Sincronia.igual([1, 2], [2, 1]), false);
});

const P = Sincronia.primeiroContato, EXEMPLO = { id: "ex", nome: "PLA Genérico" };
teste("aparelho novo: exemplos de fábrica não vão para o servidor", () => {
  igual(P([EXEMPLO], [A, B], "juntar", [EXEMPLO]), [A, B]);
  igual(P([EXEMPLO], [A, B], "aqui", [EXEMPLO]), [A, B]);
});
teste("aparelho novo: o que foi lançado antes da primeira conversa entra", () => {
  igual(P([EXEMPLO, C], [A], "juntar", [EXEMPLO]), [A, C]);
  igual(P([{ ...A, preco: 99 }], [A], "juntar", []), [A]);
});
teste("aparelho antigo: tudo já tinha subido, vale o servidor", () => igual(P([A, B], [A], "servidor", []), [A]));
teste("aparelho antigo: edição que não subiu é preservada", () => {
  igual(P([{ ...A, preco: 99 }, C], [A, B], "aqui", []), [{ ...A, preco: 99 }, B, C]);
});

// Sorteio: três aparelhos mexendo ao acaso têm de terminar iguais.
teste("sorteio: 300 rodadas com 3 aparelhos terminam iguais e sem perder item novo", () => {
  let semente = 7;
  const sorteio = (n) => { semente = (semente * 1103515245 + 12345) % 2147483648; return Math.floor(semente / 65536) % n; };
  for (let rodada = 0; rodada < 300; rodada++) {
    let servidor = [A, B], proximo = 0;
    const criados = new Set(), apagados = new Set();
    const ap = [0, 1, 2].map(() => ({ base: servidor, aqui: servidor }));
    const conversar = (x) => { const certo = J(x.base, x.aqui, servidor); servidor = certo; x.base = certo; x.aqui = certo; };
    for (let passo = 0; passo < 12; passo++) {
      const x = ap[sorteio(3)], acao = sorteio(4);
      if (acao === 0) { const id = `n${proximo++}`; criados.add(id); x.aqui = [...x.aqui, { id, nome: id }]; }
      else if (acao === 1 && x.aqui.length) { const id = x.aqui[sorteio(x.aqui.length)].id; apagados.add(id); x.aqui = x.aqui.filter((i) => i.id !== id); }
      else if (acao === 2 && x.aqui.length) { const k = sorteio(x.aqui.length); x.aqui = x.aqui.map((i, n) => (n === k ? { ...i, preco: passo } : i)); }
      else conversar(x);
    }
    ap.forEach(conversar); ap.forEach(conversar);
    ap.forEach((x) => igual(x.aqui, servidor, `rodada ${rodada}:`));
    for (const id of criados) {
      if (!apagados.has(id) && !servidor.some((i) => i.id === id)) throw new Error(`rodada ${rodada}: perdeu ${id}`);
    }
  }
});

// ------------------------------------------------- Peças que chegam fatiadas
const FATIADO = { arquivos: [
  { nome: "FINAL - corpo.3mf", mesas: [
    { mesa: 1, segundos: 3600, gramas: 60, filamentos: [{ material: "PLA", cor: "#111111", gramas: 50 }, { material: "PLA", cor: "#FFFFFF", gramas: 10 }] },
    { mesa: 2, segundos: 1800, gramas: 20, filamentos: [{ material: "PLA", cor: "#111111", gramas: 20 }] }] },
  { nome: "FINAL - teste.3mf", mesas: [{ mesa: 1, segundos: 600, gramas: 5, filamentos: [{ material: "PETG", cor: null, gramas: 5 }] }] },
] };

// ------------------------------------------ Extrato, falha, desfazer, balança

const ACERTO = { id: "m1", roloId: "r1", gramas: -30, motivo: "balanca", data: "2026-10-12" };

teste("extrato: o saldo é a soma das linhas, com compra, impressão, falha e balança", () => {
  const regs = [VENDA, { ...VENDA, id: "f1", tipo: "falha", qtd: 1, data: "2026-10-11" }];
  const linhas = Filamentos.extrato(ROLO, regs, [ACERTO]);
  igual(linhas.map((l) => [l.tipo, l.gramas]), [["compra", 1000], ["impressao", -100], ["falha", -50], ["balanca", -30]]);
  perto(Filamentos.estadoDoRolo(ROLO, regs, {}, [ACERTO]).saldo, 820);
});
teste("desfazer: entra o movimento contrário, o saldo volta e a venda sai das contas", () => {
  const desfeita = { ...VENDA, desfeitoEm: "2026-10-13" };
  igual(Filamentos.extrato(ROLO, [desfeita], []).map((l) => [l.tipo, l.gramas]), [["compra", 1000], ["impressao", -100], ["desfeito", 100]]);
  perto(Filamentos.estadoDoRolo(ROLO, [desfeita], {}).saldo, 1000);
  const ind = Resultados.indicadores([desfeita], [], [ROLO], "2026-10-01", "2026-10-31");
  perto(ind.faturamento, 0); perto(ind.pesoTotal, 0);
  igual(Resultados.resumoMensal([desfeita], [], [ROLO]), []); igual(Resultados.ranking([desfeita], [], [ROLO]), []);
  perto(Impressoes.custoMedioDoProduto("p", [{ ...desfeita, produtoId: "p" }], [ROLO]), 0);
});
teste("desfazer: acerto da balança desfeito também volta", () => {
  perto(Filamentos.estadoDoRolo(ROLO, [], {}, [{ ...ACERTO, desfeitoEm: "2026-10-13" }]).saldo, 1000);
});
teste("rolo: gastar mais do que tinha aparece negativo", () => {
  const e = Filamentos.estadoDoRolo(ROLO, [{ ...VENDA, qtd: 24 }], {});
  perto(e.saldo, -200); perto(e.restante, 0); perto(e.valorRestante, 0); igual(e.status, "esgotado");
});
teste("rolo: fechado, em uso e acabou; o que acabou não pede atenção", () => {
  igual(Filamentos.estadoDoRolo(ROLO, [], {}).situacao, "fechado");
  igual(Filamentos.estadoDoRolo(ROLO, [VENDA], {}).situacao, "em uso");
  const e = Filamentos.estadoDoRolo({ ...ROLO, ativo: false }, [{ ...VENDA, qtd: 20 }], {});
  igual([e.situacao, e.pedeAtencao], ["acabou", false]);
});
teste("balança: desconta o carretel e diz a diferença", () => {
  igual(Filamentos.acertoPorPeso(850, 1012.4, 200), { filamento: 812.4, diferenca: -37.6 });
});
teste("balança: o peso do carretel é o mesmo para a marca escrita de outro jeito", () => {
  igual(Filamentos.campoDoCarretel({ marca: " SUNLU" }), Filamentos.campoDoCarretel({ marca: "Sunlu" }));
});
teste("custo congelado: mudar o preço do rolo não muda o material de ontem", () => {
  const reg = { ...VENDA, filamentos: Impressoes.congelarCusto(VENDA.filamentos, [ROLO]) };
  perto(Impressoes.totaisDoRegistro(reg, [{ ...ROLO, custoTotal: 300 }]).custoMaterialTotal, 10);
  perto(Impressoes.totaisDoRegistro(VENDA, [{ ...ROLO, custoTotal: 300 }]).custoMaterialTotal, 30, "sem congelar");
  const editado = Impressoes.congelarCusto([{ roloId: "r1", pesoUnitG: 60 }], [{ ...ROLO, custoTotal: 300 }], reg.filamentos);
  perto(editado[0].custoG, 0.1, "corrigir as gramas mantém o custo do dia");
});
teste("código: lê do nome, continua a sequência e respeita o campo próprio", () => {
  const rolos = [{ nome: "P01 Preto" }, { nome: "P11 Verde" }, { nome: "Sem código" }];
  igual(rolos.map(Filamentos.codigoDe), ["P01", "P11", ""]);
  igual(Filamentos.proximosCodigos(rolos, 2), ["P12", "P13"]);
  igual(Filamentos.proximosCodigos([], 1), ["P01"]);
  igual(Filamentos.codigoDe({ codigo: "P05", nome: "Outro nome" }), "P05");
  igual(Filamentos.nomeDoTipo({ nome: "PETG Preto" }), "PETG Preto");
});
teste("compra: rolos iguais, com o último preço e códigos novos", () => {
  const rolos = [{ id: "a", nome: "P01 Voolt3D Preto", marca: "Voolt3D", material: "PLA", cor: "Preto", pesoInicialG: 1000, custoTotal: 70, dataCompra: "2026-08-01" },
                 { id: "b", nome: "P02 Voolt3D Preto", marca: "voolt3d", material: "pla", cor: "preto", pesoInicialG: 1000, custoTotal: 80, dataCompra: "2026-10-01" }];
  const tipos = Filamentos.tipos(rolos);
  igual(tipos.map((t) => t.id), ["b"]);
  const novos = Filamentos.comprar(tipos[0], ["P03", "P04"], { preco: 80, data: "2026-12-28" });
  igual(novos.map((r) => [r.codigo, r.nome, r.custoTotal, r.ativo]), [["P03", "P03 Voolt3D Preto", 80, true], ["P04", "P04 Voolt3D Preto", 80, true]]);
});
teste("sugestão: fica no rolo de sempre; sem saldo, vai para um igual já aberto", () => {
  const r = (id, extra) => ({ id, material: "PLA", cor: "Preto", marca: "X", pesoInicialG: 1000, ...extra });
  const rolos = [r("a"), r("novo"), r("aberto"), r("outra-marca", { marca: "Y" }), r("azul", { cor: "Azul" }), r("petg", { material: "PETG" })];
  const gasto = { a: 950, aberto: 300, "outra-marca": 500 };
  const estado = (x) => Filamentos.estadoDoRolo(x, gasto[x.id] ? [{ roloId: x.id, pesoUnitG: gasto[x.id], qtd: 1 }] : [], {});
  const escolher = (g, lista = rolos) => Filamentos.escolherRolo("a", g, lista, estado);
  igual([escolher(50), escolher(51), escolher(800), escolher(5000)], ["a", "aberto", "novo", "a"]);
  igual(escolher(51, [r("a"), r("azul", { cor: "Azul" })]), "a");
  igual(escolher(10, [r("a", { ativo: false })]), "");
  igual(Filamentos.escolherRolo("sumiu", 1, rolos, estado), "");
});
teste("receita: do cadastro; sem ela, da última impressão que deu certo", () => {
  const p = { id: "p" };
  const regs = [{ ...VENDA, produtoId: "p" }, { ...VENDA, id: "n", produtoId: "p", data: "2026-10-11", filamentos: [{ roloId: "r2", pesoUnitG: 7 }] },
                { ...VENDA, id: "f", produtoId: "p", data: "2026-10-12", tipo: "falha" }, { ...VENDA, id: "d", produtoId: "p", data: "2026-10-13", desfeitoEm: "x" }];
  igual(Impressoes.receita(p, regs), [{ roloId: "r2", pesoUnitG: 7 }]);
  igual(Impressoes.receita({ ...p, filamentos: [{ roloId: "r1", pesoUnitG: 3 }] }, regs), [{ roloId: "r1", pesoUnitG: 3 }]);
  igual(Impressoes.receita({ id: "x", pesoG: 9 }, regs), [{ roloId: "", pesoUnitG: 9 }]);
  igual(Impressoes.receita({ id: "x" }, regs), []);
});

const IMPRIMI = { produto: { id: "p", nome: "Vaso" }, data: "2026-12-28", pecas: 3, linhas: [{ roloId: "r1", gramas: 100 }, { roloId: "", gramas: 5 }],
                  custoUnit: 4, precoUnit: 10, cliente: "Ana", pago: false, parte: 0.5, motivo: "Entupiu" };
teste("imprimi: a mesa inteira sai do rolo, dividida pelas peças", () => {
  const reg = Impressoes.montar({ ...IMPRIMI, destino: "guardado" }, [ROLO]);
  perto(Impressoes.gramasDoRolo(reg, "r1"), 100); igual([reg.qtd, reg.precoUnit, reg.cliente, reg.statusPagamento, reg.filamentos.length], [3, 0, "", "pendente", 1]);
  const ind = Resultados.indicadores([reg], [], [ROLO], "", "");
  igual([ind.faturamento, ind.aReceber, ind.pessoal.pecas, ind.guardado.pecas], [0, 0, 0, 3]);
});
teste("imprimi: venda leva preço, cliente e se já pagou", () => {
  const reg = Impressoes.montar({ ...IMPRIMI, destino: "venda" }, [ROLO]);
  igual([reg.tipo, reg.precoUnit, reg.cliente, reg.statusPagamento], ["venda", 10, "Ana", "pendente"]);
  perto(Impressoes.totaisDoRegistro(reg, [ROLO]).lucro, 18);
});
teste("falhou: gasta filamento e custo na medida, sem virar venda nem uso pessoal", () => {
  const reg = Impressoes.montar({ ...IMPRIMI, destino: "falha", linhas: [{ roloId: "r1", gramas: 50 }] }, [ROLO]);
  igual([reg.qtd, reg.pecas, reg.motivo, reg.custoUnit, reg.precoUnit], [1, 3, "Entupiu", 6, 0]);
  const ind = Resultados.indicadores([reg], [], [ROLO], "", "");
  igual([ind.falhas.vezes, ind.falhas.pesoG, ind.pessoal.pecas, ind.vendas, ind.pesoTotal], [1, 50, 0, 0, 50]);
});
teste("custo do produto: o corrigido vale; sem correção, a média das impressões", () => {
  const regs = [{ ...VENDA, produtoId: "p", custoUnit: 8 }];
  perto(Impressoes.custoDoProduto({ id: "p", custoMedio: 5 }, regs, []), 8);
  perto(Impressoes.custoDoProduto({ id: "p", custoMedio: 5, custoDesde: "2026-12-28" }, regs, []), 5);
  perto(Impressoes.custoDoProduto({ id: "p", custoMedio: 5, tempoMin: 60 }, regs, []), 5);
});
teste("etiqueta: grade do QR no tamanho certo e sempre igual", () => {
  const g = QR.grade("http://192.0.2.10:8081/#rolo=rolo-planilha-1");
  igual([g.length, QR.grade("a").length, QR.grade("k".repeat(106)).length], [33, 21, 41]);
  // Soma conferida em 28/12/2026 com um leitor de verdade (OpenCV).
  igual(g.flat().reduce((s, v, i) => (s * 31 + v + i) % 1000003, 7), 473835);
  let recusou = false; try { QR.grade("k".repeat(107)); } catch (err) { recusou = true; } igual(recusou, true);
});

teste("fatiado: soma as mesas e junta a mesma cor", () => {
  const t = Calculos.somar(FATIADO);
  igual([t.segundos, t.gramas, t.filamentos.map((f) => f.gramas)], [6000, 85, [70, 10, 5]]);
});
teste("fatiado: mesa repetida multiplica e mesa com zero não entra", () => {
  const t = Calculos.somar(FATIADO, { "FINAL - corpo.3mf|2": 3, "FINAL - teste.3mf|1": 0 });
  igual([t.segundos, t.filamentos.map((f) => f.gramas)], [9000, [110, 10]]);
});
teste("fatiado: campo vazio conta como zero, não como erro", () => {
  igual(Calculos.somar(FATIADO, { "FINAL - corpo.3mf|1": "", "FINAL - corpo.3mf|2": -2, "FINAL - teste.3mf|1": "x" }).segundos, 0);
});
teste("fatiado: o custo é o mesmo da calculadora para o lote", () => {
  const total = Calculos.somar(FATIADO, { "FINAL - corpo.3mf|2": 0, "FINAL - teste.3mf|1": 0 });
  const base = { potenciaW: 55, valorCompraMaquina: 2600, vidaUtilHoras: 8000, valorKwh: 1, markupPct: 100, custoEmbalagem: 2 };
  const r = Calculos.custo(total, 4, { "PLA|#111111": 100, "PLA|#FFFFFF": 200 }, base);
  // Por peça: 12,5 g a 0,10 + 2,5 g a 0,20 + (0,055 + 0,325) / 4 + 2 de embalagem
  perto(r.custoAjustado, 1.25 + 0.5 + 0.095 + 2); perto(r.pesoPorPecaG, 15); perto(r.tempoPorPecaH, 0.25);
});
teste("fatiado: sugere rolo do mesmo material e da cor mais parecida", () => {
  const rolos = [{ id: "petg", material: "PETG", cor: "Preto", nome: "" }, { id: "b", material: "PLA", cor: "Branco", nome: "" },
    { id: "velho", material: "PLA", cor: "Preto", nome: "", ativo: false }, { id: "p", material: "PLA", cor: "", nome: "PLA Preto fosco" }];
  const de = (material, cor) => Calculos.sugerirRolo({ material, cor }, rolos);
  igual([de("PLA", "#0A0A0A"), de("PLA", "#F0F0F0"), de("PETG", "#FF0000"), de("TPU", "#000000"), de("PLA", null)], ["p", "b", "petg", "", "b"]);
});
teste("fatiado: avisa quando a cor do rolo não é a do projeto", () => {
  const preto = { cor: "Preto", nome: "P01" };
  igual(["#111111", "#FFFFFF", null].map((cor) => Calculos.corCombina({ cor }, preto)), [true, false, true]);
});
teste("fatiado: tom apagado é cinza, e verde bem escuro continua verde", () => {
  igual(["#4F5B70", "#0F3F2C", "#A5D8E2", "#141414", "#F2F2EE"].map(Calculos.nomeDaCor), ["cinza", "verde", "celeste", "preto", "branco"]);
});
teste("fatiado: nome da cor", () => {
  igual(["#D7191C", "#FFFFFF", "#0033CC", "#FFD700", null].map(Calculos.nomeDaCor), ["vermelho", "branco", "azul", "amarelo", ""]);
});

// ------------------------------------------------------- Lucro e caixa

const NO_MES = ["2026-10-01", "2026-10-31"];
const MAQUINA = { nome: "Impressora", valorCompra: 2600, vidaUtilHoras: 8000 };
const gasto = (categoria, valorUnit, data = "2026-10-05") => ({ data, categoria, valorUnit, qtd: 1 });

teste("lucro e caixa: o filamento conta uma vez em cada conta", () => {
  // Vendeu 40 com custo 16. Comprou um rolo de 100: some do caixa, não do lucro.
  const ind = Resultados.indicadores([VENDA], [gasto("Filamento", 100)], [ROLO], ...NO_MES);
  perto(ind.lucroPeriodo, 24); perto(ind.caixa, -60); perto(ind.compras.filamento, 100);
});
teste("lucro e caixa: ferramenta desconta dos dois", () => {
  const ind = Resultados.indicadores([VENDA], [gasto("Ferramentas", 10)], [ROLO], ...NO_MES);
  perto(ind.lucroPeriodo, 14); perto(ind.caixa, 30);
});
teste("lucro e caixa: impressora cadastrada só sai do caixa", () => {
  const ind = (maquinas) => Resultados.indicadores([], [gasto("Equipamentos", 2600), gasto("Equipamentos", 35)], [], ...NO_MES, maquinas);
  igual([ind([MAQUINA]).lucroPeriodo, ind([MAQUINA]).caixa], [-35, -2635]);
  igual(ind([]).lucroPeriodo, -2635, "sem cadastro"); igual(ind([{ ...MAQUINA, vidaUtilHoras: 0 }]).lucroPeriodo, -2635, "sem desgaste no custo");
});
teste("lucro e caixa: falha tira do lucro, uso pessoal não", () => {
  const extra = (tipo) => ({ ...VENDA, id: tipo, tipo, qtd: 1, precoUnit: 0 });
  perto(Resultados.indicadores([VENDA, extra("falha")], [], [ROLO], ...NO_MES).lucroPeriodo, 16);
  perto(Resultados.indicadores([VENDA, extra("pessoal")], [], [ROLO], ...NO_MES).lucroPeriodo, 24);
});
teste("lucro e caixa: venda por receber dá lucro, mas não dá caixa", () => {
  const ind = Resultados.indicadores([{ ...VENDA, statusPagamento: "pendente" }], [], [ROLO], ...NO_MES);
  igual([ind.lucroPeriodo, ind.caixa, ind.recebido, ind.aReceber], [24, 0, 0, 40]);
  igual([Resultados.recebidoDe(VENDA, 40), Resultados.recebidoDe({ ...VENDA, tipo: "pessoal" }, 40)], [40, 0]);
});
teste("lucro e caixa: os meses somados dão o período", () => {
  const regs = [VENDA, { ...VENDA, id: "v2", data: "2026-09-30" }, { ...VENDA, id: "v3", data: "2026-08-01" }];
  const gastos = [gasto("Filamento", 100), gasto("Ferramentas", 7, "2026-09-02"), gasto("Ferramentas", 9, "2026-11-01")];
  const meses = Resultados.resumoMensal(regs, gastos, [ROLO], "2026-08-15", "2026-10-31");
  const total = Resultados.indicadores(regs, gastos, [ROLO], "2026-08-15", "2026-10-31");
  igual(meses.map((m) => [m.mes, m.lucroPeriodo, m.caixa]), [["2026-09", 17, 33], ["2026-10", 24, -60]]);
  perto(total.lucroPeriodo, 41); perto(total.caixa, -27);
});

// ------------------------------------------------------- Lucro por hora

const PRODUTO = { id: "p1", nome: "Vaso", tempoMin: 90 };
const DO_VASO = { ...VENDA, produtoId: "p1", tempoMin: 60 };
const porProduto = (regs, produtos = [PRODUTO]) => Resultados.ranking(regs, produtos, [ROLO], ...NO_MES);

teste("por hora: lucro por unidade e por hora do produto", () => {
  // 2 peças de 60 min, lucro 24 no total: 12 por peça, 12 por hora.
  const [l] = porProduto([DO_VASO]);
  igual([l.nome, l.qtd, l.lucro, l.lucroUnit, l.minutos, l.lucroHora], ["Vaso", 2, 24, 12, 120, 12]);
});
teste("por hora: registro antigo usa o tempo do produto, e o guardado vale mais", () => {
  const { tempoMin, ...antigo } = DO_VASO;
  perto(porProduto([antigo])[0].lucroHora, 8);
  perto(porProduto([DO_VASO])[0].lucroHora, 12);
});
teste("por hora: venda sem tempo fica fora da conta, e aparece quantas entraram", () => {
  const semTempo = { ...VENDA, id: "v2", produtoId: "p2", produtoNome: "Placa", precoUnit: 100 };
  const linhas = porProduto([DO_VASO, semTempo]);
  igual(linhas.map((l) => [l.nome, l.lucroHora]), [["Placa", null], ["Vaso", 12]]);
  igual(Resultados.porHora(linhas), { vendas: 2, comTempo: 1, minutos: 120, lucroHora: 12 });
  igual(Resultados.porHora([]), { vendas: 0, comTempo: 0, minutos: 0, lucroHora: null });
});
teste("por hora: o Imprimi guarda o tempo por peça, e a falha guarda o que rodou", () => {
  const o = { produto: PRODUTO, data: "2026-10-10", pecas: 4, linhas: [{ roloId: "r1", gramas: 40 }], custoUnit: 1, precoUnit: 5 };
  const boa = Impressoes.montar({ ...o, destino: "venda" }, [ROLO]);
  igual([boa.tempoMin, Impressoes.minutosDoRegistro(boa)], [90, 360]);
  igual(Impressoes.minutosDoRegistro(Impressoes.montar({ ...o, destino: "falha", parte: 0.5 }, [ROLO])), 180);
  igual("tempoMin" in Impressoes.montar({ ...o, destino: "venda", produto: { id: "p", nome: "x" } }, [ROLO]), false);
});

// ------------------------------------------------------- Falhas e compras

teste("falhas: taxa por produto e por filamento", () => {
  const rolos = [{ ...ROLO, nome: "P01 Preto", cor: "Preto" }, { ...ROLO, id: "r2", nome: "P02 Verde", cor: "Verde" }];
  const reg = (tipo, produtoId, ids) => ({ data: "2026-10-10", tipo, produtoId, produtoNome: produtoId, qtd: 1, custoUnit: 2, filamentos: ids.map((roloId) => ({ roloId, pesoUnitG: 10 })) });
  const f = Resultados.taxaDeFalha([reg("venda", "a", ["r1"]), reg("pessoal", "a", ["r1", "r2"]), reg("falha", "a", ["r1", "r1"]), reg("guardado", "b", ["r2"]),
    { ...reg("falha", "b", ["r2"]), desfeitoEm: "2026-10-11" }], [], rolos, ...NO_MES);
  igual([f.total.impressoes, f.total.falhas, f.total.pct, f.total.pesoG, f.total.custoTotal], [4, 1, 25, 20, 2]);
  igual(f.produtos.map((l) => [l.nome, l.falhas, l.impressoes]), [["a", 1, 3]]);
  igual(f.filamentos.map((l) => [l.nome, l.falhas, l.impressoes]), [["Preto", 1, 3]]);
  igual(Resultados.taxaDeFalha([], [], [], ...NO_MES).total.pct, 0);
});
const comprar = (rolos, regs = [], config = { limiteEstoqueBaixoPct: 20, alertaTerminoDias: 15 }) =>
  Filamentos.paraComprar(rolos, regs, (r) => Filamentos.estadoDoRolo(r, regs, config, []), config, "2026-10-31");
const usou = (roloId, gramas, data = "2026-10-10") => ({ data, tipo: "pessoal", qtd: 1, filamentos: [{ roloId, pesoUnitG: gramas }] });
teste("comprar: outro rolo da mesma cor evita a compra, de qualquer marca", () => {
  const a = { ...ROLO, nome: "P01 Marca Preto", material: "PLA", cor: "Preto", marca: "A", dataCompra: "2020-01-01" };
  const b = { ...a, id: "r2", nome: "P02 Outro Preto", marca: "B" };
  const quase = [usou("r1", 900)];
  igual(comprar([a, b], quase), []);
  const [i] = comprar([a, { ...b, cor: "Verde" }], quase);
  igual([i.nome, i.restante, i.preco], ["Marca Preto", 100, 100]);
});
teste("comprar: filamento que acabou some da lista se você parou de usar", () => {
  const velho = { ...ROLO, nome: "P01 Rosa", material: "PLA", cor: "Rosa", ativo: false };
  igual(comprar([velho], [usou("r1", 990, "2026-10-01")]).map((i) => [i.nome, i.restante]), [["Rosa", 0]]);
  igual(comprar([velho], [usou("r1", 990, "2026-05-01")]), []);
  igual(comprar([]), []);
});

// ----------------------------------------------------------------- CSV

const linhasDoCsv = (t) => t.replace("\uFEFF", "").trim().split("\r\n");

teste("csv: vendas com vírgula, data brasileira e os números do painel", () => {
  const t = Csv.impressoes([{ ...DO_VASO, cliente: "Ana" }, { ...VENDA, tipo: "pessoal", data: "2026-10-02", produtoNome: "Teste" }], [PRODUTO], [{ ...ROLO, nome: "P01 Preto" }], ...NO_MES);
  igual(t[0], "\uFEFF");
  igual(linhasDoCsv(t).slice(1), ["02/10/2026;Uso pessoal;;Teste;2;P01 Preto;100;;16;;;;", "10/10/2026;Venda;Ana;Vaso;2;P01 Preto;100;2;16;40;24;40;Pago"]);
});
teste("csv: texto com ponto e vírgula, aspas ou cara de fórmula não quebra", () => {
  const t = Csv.despesas([{ ...gasto("Ferramentas", 12.5), descricao: 'Bico 0,4; "duro"', fornecedor: "=1+1" }], [], "", "");
  igual(linhasDoCsv(t)[1], `05/10/2026;"Bico 0,4; ""duro""";Ferramentas;'=1+1;1;12,5;12,5;Sim`);
});
teste("csv: sem tempo guardado, o lucro por hora sai vazio e não zero", () => {
  igual(linhasDoCsv(Csv.produtos(porProduto([VENDA])))[1].split(";").slice(6), ["", "1", "0", ""]);
  igual(linhasDoCsv(Csv.meses(Resultados.resumoMensal([VENDA], [gasto("Filamento", 100)], [ROLO])))[1], "10/2026;40;16;0;0;24;40;100;-60;100");
  igual(linhasDoCsv(Csv.meses([])).length, 1);
});

// -------------------------------------------------------------- Resultado

const falhas = resultados.filter((r) => !r.ok);
document.getElementById("resumo").textContent = falhas.length
  ? `${falhas.length} de ${resultados.length} testes falharam.`
  : `Os ${resultados.length} testes passaram.`;
document.getElementById("lista").append(...resultados.map((r) => {
  const li = document.createElement("li");
  li.textContent = `${r.ok ? "Passou" : "Falhou"}: ${r.nome}${r.erro ? ` — ${r.erro}` : ""}`;
  if (!r.ok) li.className = "falhou";
  return li;
}));
