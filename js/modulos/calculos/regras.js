/* =========================================================================
   Calcula.AI — calculos/regras.js
   Peças que chegam fatiadas do PC: soma as mesas, sugere o rolo de cada cor
   e prepara a conta. O custo em si é do Calculator.
   Puro: sem DOM e sem storage.
   ========================================================================= */

const Calculos = (() => {

  /** Uma linha por mesa de cada arquivo, com um código que não muda de lugar. */
  function mesas(calculo) {
    return calculo.arquivos.flatMap((a) => a.mesas.map((m) => ({
      ...m, codigo: `${a.nome}|${m.mesa}`, arquivo: a.nome,
    })));
  }

  /** "FINAL - Vaso azul.3mf" → "Vaso azul". */
  function nomeDoArquivo(nome) { return nome.replace(/^FINAL - /, "").replace(/\.3mf$/i, ""); }

  /**
   * Junta as mesas, cada uma repetida quantas vezes for impressa.
   * @param {Object} vezes código da mesa → quantas vezes (0 = não entra; sem valor = 1)
   */
  function somar(calculo, vezes = {}) {
    const filamentos = new Map();
    let segundos = 0;
    for (const m of mesas(calculo)) {
      const n = vezes[m.codigo] === undefined ? 1 : Math.max(0, Math.round(Contas.num(vezes[m.codigo])));
      segundos += m.segundos * n;
      for (const f of m.filamentos) {
        if (!n) continue;
        const chave = `${f.material || ""}|${f.cor || ""}`;
        const junto = filamentos.get(chave) || { chave, material: f.material, cor: f.cor, gramas: 0 };
        junto.gramas += f.gramas * n;
        filamentos.set(chave, junto);
      }
    }
    const lista = [...filamentos.values()].sort((a, b) => b.gramas - a.gramas);
    return { segundos, gramas: lista.reduce((s, f) => s + f.gramas, 0), filamentos: lista };
  }

  // ------------------------------------------------------- Sugestão de rolo

  const CORES = {
    preto: [20, 20, 20], branco: [245, 245, 245], cinza: [135, 135, 135], prata: [190, 190, 195],
    vermelho: [205, 30, 35], laranja: [245, 125, 30], amarelo: [245, 210, 40], dourado: [200, 160, 60],
    verde: [40, 150, 70], azul: [35, 90, 200], celeste: [150, 210, 230], roxo: [115, 60, 165], rosa: [240, 130, 175],
    marrom: [115, 70, 40], bege: [225, 205, 170],
  };
  const semAcento = Formato.semAcento;

  const SEM_COR = ["preto", "branco", "cinza", "prata"];

  /** Nome da cor mais parecida com um #RRGGBB. Tom apagado só pode ser preto, cinza ou branco. */
  function nomeDaCor(hex) {
    const m = /^#([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})$/i.exec(hex || "");
    if (!m) return "";
    const c = m.slice(1).map((x) => parseInt(x, 16));
    const longe = (nome) => CORES[nome].reduce((s, v, i) => s + (v - c[i]) ** 2, 0);
    const apagado = Math.max(...c) - Math.min(...c) < 40;
    return Object.keys(CORES).filter((nome) => SEM_COR.includes(nome) === apagado).reduce((a, b) => (longe(b) < longe(a) ? b : a));
  }

  /** O rolo tem a cor do projeto? Sem cor no projeto, não há o que comparar. */
  function corCombina(filamento, rolo) {
    const cor = nomeDaCor(filamento.cor);
    return !cor || semAcento(`${rolo.cor} ${rolo.nome}`).includes(cor);
  }

  /**
   * O rolo mais provável: mesmo material, depois mesma cor. É só sugestão: a
   * pessoa confere, porque a cor do projeto nem sempre é a do rolo usado.
   * @returns {string} código do rolo, ou "" se nenhum rolo é desse material
   */
  function sugerirRolo(filamento, rolos) {
    const material = semAcento(filamento.material);
    const nota = (r) => {
      if (r.ativo === false || (material && !semAcento(`${r.material} ${r.nome}`).includes(material))) return 0;
      return corCombina(filamento, r) ? 2 : 1;
    };
    const melhor = rolos.reduce((a, r) => (nota(r) > nota(a) ? r : a), { ativo: false });
    return nota(melhor) > 0 ? melhor.id : "";
  }

  // ----------------------------------------------------------------- Custo

  /**
   * Custo e preço por unidade. As mesas somadas contam como um lote: tempo,
   * filamento e preparo são divididos entre as unidades que saem dele.
   * @param {Object} total   resultado de somar()
   * @param {Object} precos  chave do filamento → R$ por kg
   * @param {Object} base    impressora e ajustes, nos nomes do Calculator
   */
  function custo(total, unidades, precos, base) {
    return Calculator.calcular({
      ...base,
      materiais: total.filamentos.map((f) => ({ nome: f.material, pesoG: f.gramas, precoKg: precos[f.chave] || 0 })),
      tempoMinutos: total.segundos / 60,
      quantidade: unidades,
      modoLote: true,
    });
  }

  /** Quanto mudou, em %. Sem valor de antes, null. */
  function variacao(antes, agora) { return antes > 0 ? ((agora - antes) / antes) * 100 : null; }

  return { mesas, nomeDoArquivo, somar, nomeDaCor, corCombina, sugerirRolo, custo, variacao };
})();
