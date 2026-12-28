/* =========================================================================
   Calcula.AI — hoje/tela.js
   A primeira tela: só o que pede ação agora. Entregas, próximas impressões,
   peças para confirmar, filamento curto, dinheiro a receber e avisos. Bloco
   sem nada não aparece; sem nenhum, a tela diz que está tudo em dia.
   Público: UI.Hoje.{ bind, atualizar, conferirBackup }
   ========================================================================= */

UI.Hoje = (() => {
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const moeda = Formato.moeda;

  let backup = null;        // hora do último backup do servidor
  let perguntouEm = 0;

  const linha = (texto, sobre, botao, dados = "") => `
    <li ${dados}><span><strong>${texto}</strong>${sobre ? `<small>${sobre}</small>` : ""}</span>${botao || ""}</li>`;
  const botao = (classe, rotulo) => `<button type="button" class="btn btn-secondary btn-sm ${classe}">${rotulo}</button>`;

  function bloco(titulo, itens, maximo, vista) {
    if (!itens.length) return "";
    const mais = itens.length - maximo;
    return `
      <section class="card hoje-bloco">
        <h3>${titulo}</h3>
        <ul class="lista-hoje">${itens.slice(0, maximo).join("")}</ul>
        ${mais > 0 ? `<button type="button" class="btn btn-ghost btn-sm hoje-mais" data-vista="${vista}">Ver mais ${mais}</button>` : ""}
      </section>`;
  }

  function entregas(estados) {
    return Pedidos.paraEntregar(estados, UI.isoLocal(new Date())).map((e) => linha(
      `${escapeHtml(e.pedido.cliente || "Sem nome")} <span class="selo ${e.dias !== null && e.dias < 0 ? "selo-esgotado" : e.situacao === "pronto" ? "selo-ok" : "selo-baixo"}">${e.dias !== null && e.dias < 0 ? "atrasado" : e.situacao === "pronto" ? "pronto" : "prazo perto"}</span>`,
      [escapeHtml(UI.Pedidos.prazoTexto(e.pedido)), UI.Pedidos.pecasTexto(e), e.receber ? `falta receber ${moeda(e.receber)}` : ""].filter(Boolean).join(" · "),
      e.situacao === "pronto" ? botao("hoje-entregar", "Entregar") : botao("hoje-pedido", "Abrir"), `data-pedido="${e.pedido.id}"`));
  }

  /** Rolos com pouco filamento e cores que não dão para a fila. */
  function filamentos(linhas) {
    const curtos = UI.Pedidos.filamento(linhas).tipos.filter((t) => t.falta > 0).map((t) => linha(
      `${escapeHtml(t.nome)} <span class="selo selo-esgotado">não dá para a fila</span>`,
      `precisa de ${Formato.gramasInteiras(t.precisa)} e há ${Formato.gramasInteiras(t.tem)}`));
    const rolos = UI.Rolos.lista().map((r) => ({ r, e: UI.Rolos.estado(r) })).filter((x) => x.e.pedeAtencao).sort((a, b) => a.e.pct - b.e.pct)
      .map(({ r, e }) => linha(escapeHtml(r.nome),
        `${Formato.gramasInteiras(e.restante)} restantes${e.diasRestantes !== null && e.restante > 0 ? ` · acaba em ~${Formato.plural(e.diasRestantes, "dia")}` : ""}`,
        botao("hoje-rolo", "Abrir"), `data-rolo="${r.id}"`));
    return [...curtos, ...rolos];
  }

  /** O que já foi entregue e não foi pago. O que ainda vai ser entregue aparece nas entregas. */
  function receber(estados) {
    return [
      ...[...estados.values()].filter((e) => e.situacao === "entregue" && e.receber > 0)
        .map((e) => linha(`${escapeHtml(e.pedido.cliente || "Sem nome")} · ${moeda(e.receber)}`, "pedido entregue", botao("hoje-recebi", "Recebi"), `data-pedido="${e.pedido.id}"`)),
      ...UI.Pedidos.avulsasAReceber().map((x) => {
        const t = UI.Pedidos.avulsaHtml(x);
        return linha(`${t.nome} · ${t.falta}`, t.sobre, botao("hoje-venda", "Recebi"), `data-venda="${x.reg.id}"`);
      }),
    ];
  }

  function avisos() {
    const s = Storage.estadoSync();
    const lista = [];
    if (Storage.getChave()) {
      if (s.situacao === "sem-chave") lista.push(linha("Este aparelho parou de sincronizar", "O servidor não aceitou a chave de acesso.", botao("hoje-ajustes", "Ver")));
      if (s.situacao === "erro") lista.push(linha("Parte dos dados não subiu", "Nada se perdeu aqui. Vou tentar de novo em um minuto.", botao("hoje-ajustes", "Ver")));
      if (s.situacao === "sem-servidor" && s.pendentes) lista.push(linha("Servidor fora de alcance", "O que você lançou está guardado aqui e sobe quando ele voltar."));
    }
    const horas = backup ? (Date.now() - backup) / 3600000 : 0;
    if (horas > 48) lista.push(linha("O backup do servidor está atrasado", `O último foi há ${Math.floor(horas / 24)} dias.`));
    return lista;
  }

  function atualizar() {
    if (!$("hojeBlocos")) return;
    const estados = UI.Pedidos.estados();
    const fila = UI.Pedidos.linhasDaFila(estados);
    const esperando = UI.Calculos.quantos();
    const html = [
      bloco("Avisos", avisos(), 5),
      bloco("Entregas", entregas(estados), 5, "abertos"),
      fila.length ? `
        <section class="card hoje-bloco">
          <h3>Próximas impressões</h3>
          <ol class="fila">${fila.slice(0, 3).map((l, i) => UI.Pedidos.linhaDaFilaHtml(l, i)).join("")}</ol>
          ${fila.length > 3 ? `<button type="button" class="btn btn-ghost btn-sm hoje-mais" data-vista="fila">Ver a fila toda (${fila.length})</button>` : ""}
        </section>` : "",
      bloco("Para confirmar", esperando ? [linha(Formato.plural(esperando, "peça"), "O computador calculou e espera a sua resposta.", botao("hoje-confirmar", "Ver"))] : [], 1),
      bloco("Filamento", filamentos(fila), 5, "fila"),
      bloco("Falta receber", receber(estados), 5, "receber"),
    ].join("");
    $("hojeBlocos").innerHTML = html;
    $("hojeVazio").hidden = Boolean(html);
  }

  /** Pergunta ao servidor quando foi o último backup, no máximo uma vez por hora. */
  async function conferirBackup() {
    if (Date.now() - perguntouEm < 3600000) return;
    perguntouEm = Date.now();
    backup = await Storage.ultimoBackup();
    if (backup) atualizar();
  }

  function bind() {
    $("btnHojeNovo").addEventListener("click", () => UI.Pedido.editar(null));
    $("hojeBlocos").addEventListener("click", (e) => {
      const li = e.target.closest("li");
      const d = li ? li.dataset : {};
      const alvo = (sel) => e.target.closest(sel);
      if (alvo(".hoje-pedido")) UI.Pedido.abrir(d.pedido);
      if (alvo(".hoje-entregar")) UI.Pedido.entregar(d.pedido);
      if (alvo(".hoje-recebi")) UI.Pedido.receber(d.pedido);
      if (alvo(".hoje-venda")) UI.Vendas.recebi(d.venda);
      if (alvo(".hoje-rolo")) UI.Ficha.abrir(d.rolo);
      if (alvo(".hoje-confirmar")) UI.showView("calculos");
      if (alvo(".hoje-ajustes")) UI.showView("settings");
      if (alvo(".fila-imprimi")) UI.Pedidos.imprimirDaFila(UI.Pedidos.linhasDaFila()[Number(d.i)]);
      if (alvo(".hoje-mais")) UI.Pedidos.mostrar(alvo(".hoje-mais").dataset.vista);
    });
    conferirBackup();
  }

  return { bind, atualizar, conferirBackup };
})();
