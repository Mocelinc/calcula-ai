/* =========================================================================
   Calcula.AI — main.js
   Ponto de entrada. Antes de desenhar a tela, tenta trazer os dados do
   servidor de casa; sem ele, segue com o que está guardado no aparelho.
   ========================================================================= */

document.addEventListener("DOMContentLoaded", async () => {
  ThemeManager.init();

  // Uma conversa rápida com o servidor antes de montar a tela evita o
  // efeito de ver os dados antigos e eles trocarem na sua frente.
  await Storage.sincronizar();

  UI.init();
  corDaBarraDoCelular();
  document.addEventListener("calculaai:themechange", corDaBarraDoCelular);
  avisarSincronizacao();

  // Toda conversa com o servidor termina neste evento, seja a de minuto em
  // minuto, a de depois de salvar ou a do botão em Ajustes.
  document.addEventListener("calculaai:sync", (e) => {
    if (e.detail.trouxe.length) UI.recarregarDados(e.detail.trouxe);
    else UI.Hoje.atualizar();              // o aviso de sincronização mora lá
    UI.Hoje.conferirBackup();
    UI.Settings.mostrarSync();
    avisarSincronizacao();
  });

  // Outra aba deste navegador gravou algo.
  window.addEventListener("storage", (e) => {
    const colecao = Storage.colecaoDaChave(e.key);
    if (colecao) UI.recarregarDados([colecao]);
  });

  setInterval(Storage.sincronizar, 60000);
});

/* Falha de sincronização não pode passar em silêncio: avisa uma vez, na
   tela em que a pessoa estiver. Servidor fora de alcance é normal na rua,
   então esse caso só aparece em Ajustes. */
let ultimoAviso = "";
function avisarSincronizacao() {
  const { situacao } = Storage.estadoSync();
  if (situacao === ultimoAviso) return;
  ultimoAviso = situacao;
  if (situacao === "sem-chave") UI.flash("Este aparelho não está sincronizando: confira a chave de acesso em Ajustes.");
  if (situacao === "erro") UI.flash("Parte dos dados não foi sincronizada. Veja em Ajustes.");
}

/* A barra de status do celular acompanha o fundo do tema escolhido. */
function corDaBarraDoCelular() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const cor = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (cor) meta.setAttribute("content", cor);
}

/* Guarda o site no aparelho para abrir sem internet. So funciona em HTTPS
   ou em localhost; onde nao funcionar, o site segue normal. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
