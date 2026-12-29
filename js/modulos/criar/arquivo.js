/* =========================================================================
   Calcula.AI — criar/arquivo.js
   Escreve o arquivo .3mf com uma parte por cor e junta vários num .zip.
   A arrumação é a que o Bambu Studio grava: as partes em 3D/Objects/ e, em
   Metadata/model_settings.config, qual filamento do AMS pinta cada uma.
   Pode levar uma pausa, para encaixar algo no meio da impressão.
   O arquivo não leva configuração de impressão: quem escolhe impressora,
   bico e velocidade é a pessoa, no Bambu. Puro: sem DOM e sem storage.
   ========================================================================= */

const Arquivo3D = (() => {

  const _bytes = (texto) => new TextEncoder().encode(texto);

  // ------------------------------------------------------------------- ZIP

  const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });

  function crc32(b) {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /** Aperta com o próprio navegador. Navegador antigo guarda sem apertar. */
  async function _apertar(b) {
    try {
      const fluxo = new Blob([b]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      const menor = new Uint8Array(await new Response(fluxo).arrayBuffer());
      if (menor.length < b.length) return { dados: menor, metodo: 8 };
    } catch (e) { /* sem CompressionStream */ }
    return { dados: b, metodo: 0 };
  }

  /**
   * @param {{nome:string, dados:Uint8Array}[]} arquivos
   * @returns {Promise<Uint8Array>}
   */
  async function zip(arquivos) {
    const partes = [], indice = [];
    let pos = 0;
    // Campos de 2 e 4 bytes, na ordem em que o formato pede.
    const campos = (...pares) => {
      const v = new DataView(new ArrayBuffer(pares.reduce((s, [t]) => s + t, 0)));
      let o = 0;
      for (const [t, n] of pares) { if (t === 2) v.setUint16(o, n, true); else v.setUint32(o, n, true); o += t; }
      return new Uint8Array(v.buffer);
    };
    for (const a of arquivos) {
      const nome = _bytes(a.nome), { dados, metodo } = await _apertar(a.dados);
      // 0x0800 diz que o nome está em UTF-8 (acentos); 0x21 é 01/01/1980.
      const comum = [[2, 20], [2, 0x0800], [2, metodo], [2, 0], [2, 0x21], [4, crc32(a.dados)], [4, dados.length], [4, a.dados.length], [2, nome.length], [2, 0]];
      const cabeca = campos([4, 0x04034b50], ...comum);
      indice.push(campos([4, 0x02014b50], [2, 20], ...comum, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]), nome);
      partes.push(cabeca, nome, dados);
      pos += cabeca.length + nome.length + dados.length;
    }
    const tam = indice.reduce((s, b) => s + b.length, 0), n = arquivos.length;
    partes.push(...indice, campos([4, 0x06054b50], [2, 0], [2, 0], [2, n], [2, n], [4, tam], [4, pos], [2, 0]));
    const tudo = new Uint8Array(pos + tam + 22);
    let o = 0;
    for (const b of partes) { tudo.set(b, o); o += b.length; }
    return tudo;
  }

  // ------------------------------------------------------------------- 3MF

  const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const MODELO = `${XML}<model unit="millimeter" xml:lang="pt-BR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"`
    + ' xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p">';
  const PARADO = "1 0 0 0 1 0 0 0 1 0 0 0";

  const _xml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const _num = (n) => String(Math.round(n * 1e5) / 1e5);
  const _meta = (k, v) => `<metadata key="${k}" value="${_xml(v)}"/>`;

  /** Código que se repete para a mesma peça: gerar de novo dá o mesmo arquivo. */
  const _uuid = (n) => `${n.toString(16).padStart(8, "0")}-ca1c-4a10-8a10-000000000000`;

  function _malha({ v, t }) {
    return "<mesh><vertices>" + v.map((p) => `<vertex x="${_num(p[0])}" y="${_num(p[1])}" z="${_num(p[2])}"/>`).join("")
      + "</vertices><triangles>" + t.map((f) => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join("") + "</triangles></mesh>";
  }

  const _relacao = (alvo) => _bytes(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + `<Relationship Target="${alvo}" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`);

  /**
   * @param {string} titulo
   * @param {{nome:string, x:number, y:number, partes:{nome:string, filamento:number, malha:object}[]}[]} pecas
   *   cada peça na sua posição da mesa, com uma parte por cor
   * @param {null|number} pausa altura, em mm, do topo da camada que só começa depois da pausa
   * @returns {Promise<Uint8Array>}
   */
  function tresMF(titulo, pecas, pausa = null) {
    const SUB = "/3D/Objects/object_1.model";
    let id = 0;
    const lista = pecas.map((p) => ({ ...p, partes: p.partes.map((q) => ({ ...q, id: ++id })) }));
    for (const p of lista) p.id = ++id;
    const todas = lista.flatMap((p) => p.partes);
    const sub = `${MODELO}<metadata name="BambuStudio:3mfVersion">1</metadata><resources>`
      + todas.map((q) => `<object id="${q.id}" p:UUID="${_uuid(q.id)}" type="model">${_malha(q.malha)}</object>`).join("")
      + "</resources><build/></model>";
    const principal = `${MODELO}<metadata name="Application">BambuStudio-02.05.00.66</metadata><metadata name="BambuStudio:3mfVersion">1</metadata>`
      + `<metadata name="Title">${_xml(titulo)}</metadata><resources>`
      + lista.map((p) => `<object id="${p.id}" p:UUID="${_uuid(p.id)}" type="model"><components>`
        + p.partes.map((q) => `<component p:path="${SUB}" objectid="${q.id}" p:UUID="${_uuid(100 + q.id)}" transform="${PARADO}"/>`).join("")
        + "</components></object>").join("")
      + `</resources><build p:UUID="${_uuid(200)}">`
      + lista.map((p) => `<item objectid="${p.id}" p:UUID="${_uuid(200 + p.id)}" transform="1 0 0 0 1 0 0 0 1 ${_num(p.x)} ${_num(p.y)} 0" printable="1"/>`).join("")
      + "</build></model>";
    const cores = `${XML}<config>`
      + lista.map((p) => `<object id="${p.id}">${_meta("name", p.nome)}${_meta("extruder", p.partes[0].filamento)}`
        + p.partes.map((q) => `<part id="${q.id}" subtype="normal_part">${_meta("name", q.nome)}${_meta("matrix", "1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1")}${_meta("extruder", q.filamento)}</part>`).join("")
        + "</object>").join("")
      + `<plate>${_meta("plater_id", 1)}${_meta("plater_name", "")}${_meta("locked", "false")}`
      + lista.map((p) => `<model_instance>${_meta("object_id", p.id)}${_meta("instance_id", 0)}${_meta("identify_id", 100 + p.id)}</model_instance>`).join("")
      + "</plate></config>";
    // O mesmo que "Adicionar pausa" na régua de camadas do Bambu (tipo 1).
    // Só vale ao fatiar por linha de comando com as configurações junto. Aberto
    // na janela do Bambu, este arquivo entra só como geometria e a pausa some:
    // por isso a tela ensina a pôr à mão.
    const parar = pausa === null ? [] : [{ nome: "Metadata/custom_gcode_per_layer.xml", dados: _bytes(`${XML}<custom_gcodes_per_layer><plate><plate_info id="1"/>`
      + `<layer top_z="${_num(pausa)}" type="1" extruder="1" color="" extra="" gcode="M400 U1"/><mode value="MultiAsSingle"/></plate></custom_gcodes_per_layer>`) }];
    const tipos = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
      + '<Default Extension="config" ContentType="text/xml"/><Default Extension="xml" ContentType="text/xml"/></Types>';
    return zip([
      { nome: "[Content_Types].xml", dados: _bytes(tipos) },
      { nome: "_rels/.rels", dados: _relacao("/3D/3dmodel.model") },
      { nome: "3D/3dmodel.model", dados: _bytes(principal) },
      { nome: "3D/_rels/3dmodel.model.rels", dados: _relacao(SUB) },
      { nome: "3D/Objects/object_1.model", dados: _bytes(sub) },
      { nome: "Metadata/model_settings.config", dados: _bytes(cores) },
      ...parar,
    ]);
  }

  return { crc32, zip, tresMF };
})();
