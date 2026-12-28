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
teste("fatiado: nome da cor", () => {
  igual(["#D7191C", "#FFFFFF", "#0033CC", "#FFD700", null].map(Calculos.nomeDaCor), ["vermelho", "branco", "azul", "amarelo", ""]);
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
