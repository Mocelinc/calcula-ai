/* =========================================================================
   Calcula.AI — sw.js
   Service worker: guarda o site no aparelho para ele abrir sem internet.

   Como atualizar: troque o numero da VERSAO. O navegador vai baixar tudo
   de novo e apagar o pacote antigo. Sem isso, o celular continua abrindo
   a versao guardada mesmo depois de voce publicar mudancas.
   ========================================================================= */

const VERSAO = "calcula-ai-v8";

const ARQUIVOS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./favicon.svg",
  "./css/themes.css",
  "./css/base.css",
  "./css/layout.css",
  "./css/components.css",
  "./css/calc.css",
  "./css/lists.css",
  "./css/operacao.css",
  "./css/criar.css",
  "./css/utils.css",
  "./css/mobile.css",
  "./js/base/contas.js",
  "./js/base/formato.js",
  "./js/base/sincronia.js",
  "./js/base/storage.js",
  "./js/base/theme.js",
  "./js/base/ui.js",
  "./js/modulos/calculadora/regras.js",
  "./js/modulos/filamentos/regras.js",
  "./js/modulos/filamentos/qr.js",
  "./js/modulos/impressoes/regras.js",
  "./js/modulos/pedidos/regras.js",
  "./js/modulos/resultados/regras.js",
  "./js/modulos/resultados/csv.js",
  "./js/modulos/calculos/regras.js",
  "./js/modulos/criar/regras.js",
  "./js/modulos/criar/forma.js",
  "./js/modulos/criar/arquivo.js",
  "./js/modulos/criar/chaveiro.js",
  "./js/modulos/criar/montagem.js",
  "./js/modulos/criar/modelos.js",
  "./js/modulos/calculadora/entrada.js",
  "./js/modulos/calculadora/materiais.js",
  "./js/modulos/calculadora/resultado.js",
  "./js/modulos/filamentos/tela.js",
  "./js/modulos/filamentos/ficha.js",
  "./js/modulos/impressoes/tela.js",
  "./js/modulos/impressoes/imprimi.js",
  "./js/modulos/impressoes/vender.js",
  "./js/modulos/pedidos/tela.js",
  "./js/modulos/pedidos/ficha.js",
  "./js/modulos/pedidos/clientes.js",
  "./js/modulos/hoje/tela.js",
  "./js/modulos/produtos/tela.js",
  "./js/modulos/calculos/tela.js",
  "./js/modulos/resultados/painel.js",
  "./js/modulos/resultados/despesas.js",
  "./js/modulos/criar/tela.js",
  "./js/modulos/ajustes/tela.js",
  "./js/modulos/ajustes/impressoras.js",
  "./js/main.js",
  "./fontes/RussoOne-Regular.ttf",
  "./fontes/Poppins-Bold.ttf",
  "./fontes/DancingScript-Bold.ttf",
  "./icons/icone-192.png",
  "./icons/icone-512.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(VERSAO)
      .then((c) => c.addAll(ARQUIVOS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((chaves) => Promise.all(chaves.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;

  // A API do servidor de casa nunca sai do cache: os dados precisam ser os
  // de agora. Sem rede, o app já trabalha com o que está no aparelho.
  if (new URL(req.url).pathname.includes("/api/")) return;

  // A pagina em si vem da rede quando da, para voce receber as atualizacoes;
  // offline, cai na copia guardada.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((r) => {
          const copia = r.clone();
          caches.open(VERSAO).then((c) => c.put(req, copia));
          return r;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  // Arquivos (css, js, icones) saem da copia local,
  // que e instantanea, e sao atualizados em segundo plano.
  e.respondWith(
    caches.match(req).then((guardado) => {
      const rede = fetch(req)
        .then((r) => {
          if (r && (r.ok || r.type === "opaque")) {
            const copia = r.clone();
            caches.open(VERSAO).then((c) => c.put(req, copia));
          }
          return r;
        })
        .catch(() => guardado);
      return guardado || rede;
    })
  );
});
