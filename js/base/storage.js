/* =========================================================================
   Calcula.AI — base/storage.js
   Camada de persistência. Os dados ficam no localStorage do navegador e,
   quando o servidor de casa está ao alcance, sobem para ele também.
   As fotos dos produtos ficam à parte, no IndexedDB (ver "Fotos" abaixo),
   porque o localStorage tem só uns 5 MB para o app inteiro.
   ========================================================================= */

const Storage = (() => {
  const PREFIX = "calculaAI_";

  const KEYS = {
    MACHINE_PROFILES: PREFIX + "machineProfiles",
    MATERIAL_PROFILES: PREFIX + "materialProfiles",
    SETTINGS: PREFIX + "settings",
    THEME: PREFIX + "theme",
    ROLOS: PREFIX + "rolos",
    PRODUTOS: PREFIX + "produtos",
    REGISTROS: PREFIX + "registros",
    MOVIMENTOS: PREFIX + "movimentos",
    DESPESAS: PREFIX + "despesas",
    CLIENTES: PREFIX + "clientes",
    PEDIDOS: PREFIX + "pedidos",
    PAGAMENTOS: PREFIX + "pagamentos",
    NEGOCIO: PREFIX + "negocio",
    SYNC: PREFIX + "sync",               // marcas de hora das versões antigas do app
    ESTADO_SYNC: PREFIX + "estadoSync",  // versão e base de cada coleção
    FOTOS_APAGAR: PREFIX + "fotosApagar",
    CHAVE: PREFIX + "chave",             // chave de acesso ao servidor
  };

  /** O que é só deste aparelho: não entra no backup nem é restaurado dele. */
  const SO_DAQUI = new Set([KEYS.SYNC, KEYS.ESTADO_SYNC, KEYS.FOTOS_APAGAR, KEYS.CHAVE]);

  /**
   * Quais chaves viajam para o servidor, e com que nome lá. O resto
   * (tema, chave, estado da sincronização) é de cada aparelho e fica aqui.
   */
  const COLECOES = {
    [PREFIX + "rolos"]: "rolos",
    [PREFIX + "produtos"]: "produtos",
    [PREFIX + "registros"]: "registros",
    [PREFIX + "movimentos"]: "movimentos",   // acertos do rolo: balança e "acabou"
    [PREFIX + "despesas"]: "despesas",
    [PREFIX + "clientes"]: "clientes",
    [PREFIX + "pedidos"]: "pedidos",
    [PREFIX + "pagamentos"]: "pagamentos",   // cada valor recebido de um pedido
    [PREFIX + "negocio"]: "negocio",
    [PREFIX + "machineProfiles"]: "impressoras",
    [PREFIX + "settings"]: "ajustes",
  };

  /** Perfis padrão criados na primeira execução (primeiro uso do app). */
  const DEFAULT_MACHINE_PROFILES = [
    // Consumo médio durante a impressão (~55W) baseado em medições da comunidade
    // Bambu Lab; a potência nominal/máxima da fonte é 150W (só no aquecimento).
    // Vida útil de 8.000h é uma estimativa de partida — ajuste conforme seu uso.
    // Se zerar, a depreciação simplesmente sai do cálculo.
    { id: "machine-default-1", nome: "Bambu Lab A1 mini", potenciaW: 55, valorCompra: 2600, vidaUtilHoras: 8000 },
  ];

  // Preços de exemplo (os mesmos usados como referência no briefing do projeto).
  const DEFAULT_MATERIAL_PROFILES = [
    { id: "material-default-1", nome: "PLA Genérico", precoKg: 90 },
    { id: "material-default-2", nome: "PETG Premium", precoKg: 150 },
  ];

  /** Parâmetros do negócio — os mesmos da aba "Configuracoes" da planilha. */
  const DEFAULT_NEGOCIO = {
    limiteEstoqueBaixoPct: 20,   // abaixo disso o rolo entra como estoque baixo
    alertaTerminoDias: 15,       // aviso quando a previsão de término for menor que isso
  };

  const DEFAULT_SETTINGS = {
    // R$/kWh de partida. Cada um troca pelo da sua conta de luz.
    valorKwh: 0.945,
    valorHora: 0, // não confirmado — defina quanto vale a sua hora de trabalho
    prepMinutos: 0,
    custoEmbalagem: 0,
    custosExtras: 0,
    markup: 100, // margem de lucro (%) — chips e campo "Outro…" da calculadora
  };

  function _read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      console.warn(`Calcula.AI: falha ao ler "${key}" do localStorage`, err);
      return fallback;
    }
  }

  function _write(key, value) {
    try {
      const texto = JSON.stringify(value);
      if (localStorage.getItem(key) === texto) return true;   // nada mudou
      localStorage.setItem(key, texto);
      if (COLECOES[key]) _agendarEnvio();   // o servidor também guarda isto
      return true;
    } catch (err) {
      console.error(`Calcula.AI: falha ao gravar "${key}" no localStorage`, err);
      return false;
    }
  }

  function _uid(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  // ---------------------------------------------------------------- Perfis

  function getMachineProfiles() {
    const list = _read(KEYS.MACHINE_PROFILES, null);
    // Os exemplos aparecem na tela, mas só são gravados se você mexer neles:
    // gravados, iriam para o servidor por cima dos seus dados.
    return list && list.length ? list : structuredClone(DEFAULT_MACHINE_PROFILES);
  }

  function getMaterialProfiles() {
    const list = _read(KEYS.MATERIAL_PROFILES, null);
    if (!list || !list.length) {
      _write(KEYS.MATERIAL_PROFILES, DEFAULT_MATERIAL_PROFILES);
      return structuredClone(DEFAULT_MATERIAL_PROFILES);
    }
    return list;
  }

  function saveMaterialProfiles(list) {
    return _write(KEYS.MATERIAL_PROFILES, list);
  }

  /* =======================================================================
     Sincronização com o servidor de casa
     -----------------------------------------------------------------------
     O app continua guardando tudo no navegador — é o que o deixa rápido e
     funcionando sem internet. Quando o servidor está ao alcance, cada
     coleção é comparada item por item com a de lá e as duas são juntadas
     (a regra mora em js/sincronia.js). Sem servidor, nada quebra: o
     aparelho trabalha sozinho e acerta as contas quando ele voltar.

     Para cada coleção guardamos a versão do servidor e a base: como ela
     estava na última conversa. O que difere da base é o que falta subir.
     ======================================================================= */

  const API = "api";
  const CHAVE_DE = Object.fromEntries(Object.entries(COLECOES).map(([k, n]) => [n, k]));

  /** "sem-servidor" | "sem-chave" | "erro" | "ok" */
  let situacao = "sem-servidor";
  let ultimaSync = 0;
  let timerEnvio = null;
  let emAndamento = null;

  function _estadoDe(nome) { return (_read(KEYS.ESTADO_SYNC, {}) || {})[nome] || null; }
  function _guardarEstado(nome, estado) {
    const todos = _read(KEYS.ESTADO_SYNC, {}) || {};
    if (estado) todos[nome] = estado; else delete todos[nome];
    localStorage.setItem(KEYS.ESTADO_SYNC, JSON.stringify(todos));
  }

  /** Nome da coleção guardada numa chave do localStorage, ou undefined. */
  function colecaoDaChave(chave) { return COLECOES[chave]; }

  function getChave() { return _read(KEYS.CHAVE, "") || ""; }
  /* Peças fatiadas que esperam resposta. Ficam só no servidor: sem ele, não há
     o que mostrar, e o que for descartado não sobra em aparelho nenhum. */
  const Fatiados = {
    /** @returns {Promise<Array|null>} null quando não deu para perguntar ao servidor */
    async listar() {
      if (!getChave()) return null;
      try {
        const r = await _api("calculos");
        return r.ok ? await r.json() : null;
      } catch (err) { return null; }
    },
    ligar: (calculo, produtoId, escolha) => Fatiados._responder(`calculos/${calculo.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ versao: calculo.versao, produtoId, escolha }),
    }),
    descartar: (calculo) => Fatiados._responder(`calculos/${calculo.id}?versao=${calculo.versao}`, { method: "DELETE" }),
    /** "ok" | "mudou" (fatiado de novo, ou já respondido em outro aparelho) | "falhou" */
    async _responder(caminho, opcoes) {
      try {
        const r = await _api(caminho, opcoes);
        return r.ok ? "ok" : r.status === 409 || r.status === 404 ? "mudou" : "falhou";
      } catch (err) { return "falhou"; }
    },
  };

  /**
   * Quando o servidor fez o último backup, em milissegundos.
   * @returns {Promise<number|null>} null quando não deu para saber
   */
  async function ultimoBackup() {
    if (!getChave()) return null;
    try {
      const r = await _api("backup");
      return r.ok ? (await r.json()).ultimo : null;
    } catch (err) { return null; }
  }

  function saveChave(chave) { return _write(KEYS.CHAVE, String(chave || "").trim()); }

  function _api(caminho, opcoes = {}, ms = 10000) {
    // O limite vale até o fim da leitura da resposta, não só até ela começar:
    // conexão que morre no meio travaria a sincronização para sempre.
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), ms);
    return fetch(`${API}/${caminho}`, {
      ...opcoes,
      headers: { ...(opcoes.headers || {}), "X-Chave": encodeURIComponent(getChave()) },
      signal: ctrl.signal,
      cache: "no-store",
    });
  }

  /** Junta as gravações de um segundo e conversa com o servidor uma vez só. */
  function _agendarEnvio() {
    clearTimeout(timerEnvio);
    timerEnvio = setTimeout(sincronizar, 1200);
  }

  /** Itens de fábrica que nunca devem subir, a não ser que um registro os use. */
  function _exemplos(nome) {
    if (nome === "impressoras") return DEFAULT_MACHINE_PROFILES;
    if (nome !== "rolos") return [];
    const usados = new Set(getRegistros().flatMap((r) =>
      (r.filamentos || []).map((f) => f.roloId).concat(r.roloId || [])).concat(getMovimentos().map((m) => m.roloId)));
    return DEFAULT_MATERIAL_PROFILES.map(_comoRolo).filter((r) => !usados.has(r.id));
  }

  /** Calcula o que deve valer para uma coleção, dado o que está no servidor. */
  function _resolver(nome, aqui, remoto) {
    const estado = _estadoDe(nome);
    if (!remoto.dados || (estado && estado.forcar)) return aqui;
    if (estado) return Sincronia.juntar(estado.base, aqui, remoto.dados);
    // Primeira conversa. A versão antiga do app guardava a hora da última
    // alteração: ela diz se ficou algo daqui sem subir.
    const marca = (_read(KEYS.SYNC, {}) || {})[nome];
    const modo = marca === undefined ? "juntar" : marca > remoto.atualizadoEm ? "aqui" : "servidor";
    return Sincronia.primeiroContato(aqui, remoto.dados, modo, _exemplos(nome));
  }

  /** @returns {Promise<boolean>} true se algo mudou neste aparelho */
  async function _sincronizarColecao(nome, remoto) {
    const chave = CHAVE_DE[nome];
    let mudou = false;
    for (let tentativa = 0; tentativa < 4; tentativa++) {
      // Daqui até o PUT não há espera: ninguém grava no meio da conta.
      const bruto = localStorage.getItem(chave);
      if (bruto === null && !remoto.dados) return mudou;
      const aqui = bruto === null ? null : JSON.parse(bruto);
      const certo = aqui === null ? remoto.dados : _resolver(nome, aqui, remoto);
      const forcar = Boolean((_estadoDe(nome) || {}).forcar);

      if (!Sincronia.igual(certo, aqui)) {
        localStorage.setItem(chave, JSON.stringify(certo));
        mudou = true;
      }
      if (remoto.dados && !forcar) _guardarEstado(nome, { versao: remoto.versao, base: remoto.dados });
      if (remoto.dados && Sincronia.igual(certo, remoto.dados)) {
        _guardarEstado(nome, { versao: remoto.versao, base: remoto.dados });
        return mudou;
      }

      const r = await _api(`colecao/${nome}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dados: certo, base: remoto.versao }),
      }, 15000);
      if (r.ok) {
        _guardarEstado(nome, { versao: (await r.json()).versao, base: certo });
        return mudou;
      }
      if (r.status !== 409) throw new Error(`o servidor recusou ${nome} (${r.status})`);
      remoto = await r.json();   // outro aparelho gravou no meio: junta de novo
    }
    throw new Error(`${nome} mudou no servidor várias vezes seguidas`);
  }

  async function _conversar() {
    let remoto;
    try {
      const r = await _api("estado");
      if (r.status === 401) { situacao = "sem-chave"; return []; }
      if (!r.ok) throw new Error("sem servidor");
      remoto = await r.json();
    } catch (err) {
      situacao = "sem-servidor";
      return [];
    }

    const trouxe = [];
    let falhou = false;
    // Os rolos por último: é pelos registros e acertos que se sabe se um rolo de exemplo está em uso.
    for (const nome of Object.values(COLECOES).sort((a, b) => (a === "rolos") - (b === "rolos"))) {
      try {
        if (await _sincronizarColecao(nome, remoto[nome] || { dados: null, versao: 0, atualizadoEm: 0 })) trouxe.push(nome);
      } catch (err) {
        falhou = true;
        console.warn(`Calcula.AI: falha ao sincronizar ${nome}`, err);
      }
    }
    situacao = falhou ? "erro" : "ok";
    if (!falhou) ultimaSync = Date.now();
    Fotos.sincronizar().catch((err) => console.warn("Calcula.AI: falha ao sincronizar as fotos", err));
    return trouxe;
  }

  /**
   * Conversa completa com o servidor. Chamadas ao mesmo tempo dividem a
   * mesma conversa. No fim avisa a página com o evento "calculaai:sync".
   * @returns {Promise<{servidor:boolean, trouxe:string[]}>}
   */
  function sincronizar() {
    if (!emAndamento) {
      emAndamento = _conversar().catch((err) => {
        situacao = "erro";
        console.warn("Calcula.AI: a sincronização falhou", err);
        return [];
      }).then((trouxe) => {
        emAndamento = null;
        document.dispatchEvent(new CustomEvent("calculaai:sync", { detail: { trouxe } }));
        if (situacao === "ok" && _pendentes()) _agendarEnvio();   // gravaram durante a conversa
        return { servidor: situacao === "ok", trouxe };
      });
    }
    return emAndamento;
  }

  /** Quantas coleções têm algo que o servidor ainda não viu. */
  function _pendentes() {
    return Object.entries(COLECOES).filter(([chave, nome]) => {
      const bruto = localStorage.getItem(chave);
      const estado = _estadoDe(nome);
      return bruto !== null && !(estado && !estado.forcar && Sincronia.igual(JSON.parse(bruto), estado.base));
    }).length;
  }

  /* =======================================================================
     Fotos dos produtos
     -----------------------------------------------------------------------
     Cada foto mora no IndexedDB do navegador (cabe muito mais que no
     localStorage e funciona sem internet) e numa tabela própria no SQLite
     do servidor. O produto guarda só o código da foto (fotoId).

     Uma foto nunca é editada: trocar a foto gera um código novo e apaga o
     antigo. Assim não existe "qual versão é a mais nova" — ou o aparelho
     tem a foto, ou busca no servidor.
     ======================================================================= */

  const Fotos = (() => {
    const BANCO = "calculaAI_fotos";
    const LOJA = "fotos";
    let conexao = null;
    const urls = new Map();   // fotoId -> object URL já criado nesta sessão

    function abrir() {
      if (conexao) return conexao;
      conexao = new Promise((ok, falha) => {
        if (!("indexedDB" in window)) { falha(new Error("sem IndexedDB")); return; }
        const req = indexedDB.open(BANCO, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(LOJA, { keyPath: "id" });
        req.onsuccess = () => ok(req.result);
        req.onerror = () => falha(req.error);
      });
      return conexao;
    }

    async function _tx(modo, acao) {
      const db = await abrir();
      return new Promise((ok, falha) => {
        const t = db.transaction(LOJA, modo);
        const req = acao(t.objectStore(LOJA));
        t.oncomplete = () => ok(req ? req.result : undefined);
        t.onerror = () => falha(t.error);
      });
    }

    const _pegar = (id) => _tx("readonly", (l) => l.get(id));
    const _por = (reg) => _tx("readwrite", (l) => l.put(reg));
    const _tirar = (id) => _tx("readwrite", (l) => l.delete(id));
    const _todas = () => _tx("readonly", (l) => l.getAll());

    const idValido = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);

    async function _subir(reg) {
      const r = await _api(`foto/${reg.id}`, {
        method: "PUT",
        headers: { "Content-Type": reg.tipo || "image/webp" },
        body: reg.blob,
      }, 15000);
      if (!r.ok) throw new Error("servidor recusou a foto");
      await _por({ ...reg, enviada: true });
    }

    async function _baixar(id) {
      const r = await _api(`foto/${id}`, {}, 15000);
      if (!r.ok) return null;
      const blob = await r.blob();
      const reg = { id, blob, tipo: blob.type, enviada: true };
      await _por(reg);
      return reg;
    }

    /** Guarda a foto aqui e tenta mandar para o servidor na mesma hora. */
    async function salvar(id, blob) {
      if (!idValido(id)) throw new Error("código de foto inválido");
      const reg = { id, blob, tipo: blob.type, enviada: false };
      await _por(reg);
      if (situacao === "ok") _subir(reg).catch(() => {});   // se falhar, vai na próxima conversa
    }

    /** Apaga aqui e no servidor. Se o servidor estiver fora, fica anotado. */
    async function apagar(id) {
      if (!idValido(id)) return;
      if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
      await _tirar(id).catch(() => {});
      const fila = new Set(_read(KEYS.FOTOS_APAGAR, []));
      fila.add(id);
      _write(KEYS.FOTOS_APAGAR, [...fila]);
      if (situacao === "ok") _apagarPendentes().catch(() => {});
    }

    async function _apagarPendentes() {
      const fila = _read(KEYS.FOTOS_APAGAR, []) || [];
      const resta = [];
      for (const id of fila) {
        try {
          const r = await _api(`foto/${id}`, { method: "DELETE" });
          if (!r.ok && r.status !== 404) resta.push(id);
        } catch (err) { resta.push(id); }
      }
      _write(KEYS.FOTOS_APAGAR, resta);
    }

    /**
     * Endereço para usar num <img>. Busca no aparelho; se não tiver,
     * tenta o servidor. Devolve "" quando a foto não existe em lugar nenhum.
     */
    async function url(id) {
      if (!idValido(id)) return "";
      if (urls.has(id)) return urls.get(id);
      let reg = await _pegar(id).catch(() => null);
      if (!reg) reg = await _baixar(id).catch(() => null);
      if (!reg) return "";
      const u = URL.createObjectURL(reg.blob);
      urls.set(id, u);
      return u;
    }

    /** Endereço já pronto (sem esperar), quando a foto já foi aberta antes. */
    function urlPronta(id) { return urls.get(id) || ""; }

    /**
     * Conversa com o servidor: sobe as fotos que ainda não foram, apaga as
     * que ficaram na fila e baixa as dos produtos que este aparelho não tem.
     */
    async function sincronizar() {
      await _apagarPendentes();
      const aqui = await _todas();
      for (const reg of aqui.filter((r) => !r.enviada)) {
        // Uma foto recusada não pode segurar as outras.
        await _subir(reg).catch((err) => console.warn("Calcula.AI: foto não subiu", reg.id, err));
      }
      const temAqui = new Set(aqui.map((r) => r.id));
      const precisa = (_read(KEYS.PRODUTOS, []) || [])
        .map((p) => p.fotoId)
        .filter((id) => idValido(id) && !temAqui.has(id));
      for (const id of precisa) await _baixar(id).catch(() => {});
    }

    /** Para o backup .json: todas as fotos como texto (data URL). */
    async function exportar() {
      const lista = await _todas().catch(() => []);
      const ler = (blob) => new Promise((ok) => {
        const fr = new FileReader();
        fr.onload = () => ok(fr.result);
        fr.onerror = () => ok("");
        fr.readAsDataURL(blob);
      });
      const saida = {};
      for (const reg of lista) saida[reg.id] = await ler(reg.blob);
      return saida;
    }

    async function importar(mapa) {
      let n = 0;
      for (const [id, dataUrl] of Object.entries(mapa || {})) {
        if (!idValido(id) || typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) continue;
        const blob = await (await fetch(dataUrl)).blob();
        await _por({ id, blob, tipo: blob.type, enviada: false });
        n++;
      }
      return n;
    }

    return { salvar, apagar, url, urlPronta, sincronizar, exportar, importar };
  })();

  /** Para a tela de Ajustes mostrar em que pé está. */
  function estadoSync() {
    return { situacao, ultimaSync, pendentes: _pendentes() };
  }

  // ----------------------------------------------------- Listas do negócio
  // Rolos, produtos, registros de impressão e despesas. Todas seguem o mesmo
  // formato: uma lista de objetos, cada um com o seu id.

  function _lista(key) { return _read(key, []) || []; }

  const LER = {
    rolos: getRolos,
    produtos: getProdutos,
    registros: getRegistros,
    movimentos: getMovimentos,
    despesas: getDespesas,
    clientes: getClientes,
    pedidos: getPedidos,
    pagamentos: getPagamentos,
    impressoras: getMachineProfiles,
  };

  /**
   * Grava um item só, partindo da lista que está valendo agora. É por aqui
   * que toda tela salva: gravar a lista que a tela tinha na memória apagaria
   * o que outra aba ou outro aparelho acabou de lançar.
   * @param {object} dados os campos a gravar
   * @param {object} [antes] o item como estava quando a janela abriu: campo
   *   que ficou igual não é regravado, e a mudança feita em outro lugar vale
   * @returns {boolean} se o navegador aceitou gravar
   */
  function salvarItem(colecao, id, dados, antes) {
    const lista = LER[colecao]();
    const i = lista.findIndex((x) => x.id === id);
    if (i < 0) {
      lista.push({ ...antes, id, ...dados });
    } else {
      const mudou = Object.entries(dados).filter(([campo, v]) => !antes || !Sincronia.igual(v, antes[campo]));
      lista[i] = { ...lista[i], ...Object.fromEntries(mudou) };
    }
    return _write(CHAVE_DE[colecao], lista);
  }

  function removerItem(colecao, id) {
    return _write(CHAVE_DE[colecao], LER[colecao]().filter((x) => x.id !== id));
  }

  /** Um filamento do catálogo antigo (preço por quilo) visto como rolo de 1 kg. */
  function _comoRolo(m) {
    return {
      id: m.id || _uid("rolo"),
      nome: m.nome,
      material: "PLA",
      cor: "",
      marca: "",
      pesoInicialG: 1000,
      custoTotal: Number(m.precoKg) || 0,
      dataCompra: "",
      fornecedor: "",
      ativo: true,
    };
  }

  /**
   * Na primeira vez, aproveita o catálogo antigo de filamentos — em que cada
   * item era só um preço por quilo — e transforma cada um num rolo de 1 kg.
   * Assim ninguém perde o que já tinha cadastrado.
   */
  function getRolos() {
    const atual = _read(KEYS.ROLOS, null);
    if (atual) return atual;

    const antigos = _read(KEYS.MATERIAL_PROFILES, null);
    if (!antigos) return DEFAULT_MATERIAL_PROFILES.map(_comoRolo);   // exemplos: não grava
    const convertidos = antigos.map(_comoRolo);
    _write(KEYS.ROLOS, convertidos);
    return convertidos;
  }

  function getProdutos() { return _lista(KEYS.PRODUTOS); }

  function getRegistros() { return _lista(KEYS.REGISTROS); }

  function getMovimentos() { return _lista(KEYS.MOVIMENTOS); }

  function getDespesas() { return _lista(KEYS.DESPESAS); }

  function getClientes() { return _lista(KEYS.CLIENTES); }

  function getPedidos() { return _lista(KEYS.PEDIDOS); }

  function getPagamentos() { return _lista(KEYS.PAGAMENTOS); }

  function getNegocio() { return { ...DEFAULT_NEGOCIO, ..._read(KEYS.NEGOCIO, {}) }; }
  function saveNegocio(partial) { return _write(KEYS.NEGOCIO, { ...getNegocio(), ...partial }); }

  // -------------------------------------------------------------- Settings

  function getSettings() {
    return { ...DEFAULT_SETTINGS, ..._read(KEYS.SETTINGS, {}) };
  }

  function saveSettings(partial) {
    const merged = { ...getSettings(), ...partial };
    return _write(KEYS.SETTINGS, merged);
  }

  // ----------------------------------------------------------------- Tema

  function getTheme() {
    return _read(KEYS.THEME, "dark-dracula");
  }

  function saveTheme(themeName) {
    return _write(KEYS.THEME, themeName);
  }

  // --------------------------------------------------------- Backup (I/O)

  /** Reúne os dados do app (e as fotos) num único objeto. */
  async function exportAll() {
    const dump = {};
    Object.values(KEYS).filter((key) => !SO_DAQUI.has(key)).forEach((key) => {
      const raw = localStorage.getItem(key);
      if (raw !== null) dump[key] = JSON.parse(raw);
    });
    return {
      app: "Calcula.AI",
      version: 2,
      exportedAt: new Date().toISOString(),
      data: dump,
      fotos: await Fotos.exportar(),
    };
  }

  async function downloadExport() {
    const payload = await exportAll();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `calcula-ai-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /**
   * Restaura um backup exportado antes. Confere tudo primeiro e só depois
   * grava. O que for restaurado passa a valer também no servidor, no lugar
   * do que está lá: é isso que se espera de restaurar um backup.
   * @returns {Promise<{chaves:number, fotos:number}>}
   */
  async function importAll(payload) {
    if (!payload || typeof payload !== "object" || !payload.data || typeof payload.data !== "object") {
      throw new Error("Arquivo de backup inválido: formato inesperado.");
    }
    const aceitas = new Set(Object.values(KEYS).filter((key) => !SO_DAQUI.has(key)));
    const itens = Object.entries(payload.data).filter(([key]) => aceitas.has(key));
    if (!itens.length) throw new Error("Nenhum dado reconhecido foi encontrado no arquivo.");

    const LISTAS = new Set(Object.keys(LER).map((nome) => CHAVE_DE[nome]).concat(KEYS.MATERIAL_PROFILES));
    for (const [key, value] of itens) {
      if (LISTAS.has(key)) {
        const ids = Array.isArray(value) ? value.map((x) => x && x.id) : [null];
        if (!ids.every((id) => typeof id === "string" && id) || new Set(ids).size !== ids.length) {
          throw new Error(`Arquivo de backup inválido: a lista "${key.replace(PREFIX, "")}" está com defeito.`);
        }
      } else if (key !== KEYS.THEME && (!value || typeof value !== "object" || Array.isArray(value))) {
        throw new Error(`Arquivo de backup inválido: "${key.replace(PREFIX, "")}" está com defeito.`);
      }
    }

    for (const [key, value] of itens) {
      localStorage.setItem(key, JSON.stringify(value));
      if (COLECOES[key]) _guardarEstado(COLECOES[key], { forcar: true });
    }
    const fotos = payload.fotos ? await Fotos.importar(payload.fotos) : 0;
    return { chaves: itens.length, fotos };
  }

  return {
    KEYS,
    uid: _uid,
    getMachineProfiles,
    getMaterialProfiles,
    saveMaterialProfiles,
    getRolos,
    getProdutos,
    getRegistros,
    getMovimentos,
    getDespesas,
    getClientes,
    getPedidos,
    getPagamentos,
    getNegocio,
    saveNegocio,
    getSettings,
    saveSettings,
    getTheme,
    saveTheme,
    downloadExport,
    importAll,
    salvarItem,
    removerItem,
    sincronizar,
    estadoSync,
    colecaoDaChave,
    getChave,
    saveChave,
    fotos: Fotos,
    calculos: Fatiados,
    ultimoBackup,
  };
})();
