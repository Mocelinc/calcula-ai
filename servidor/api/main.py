"""
Calcula.AI — API de dados
=========================
Guarda as colecoes do app (rolos, produtos, registros, movimentos, despesas,
negocio, impressoras e ajustes) num SQLite, para o celular e o PC enxergarem os
mesmos dados.

Cada colecao e gravada inteira e tem um numero de VERSAO, que so o servidor
aumenta. Quem grava diz de qual versao partiu. Se outra pessoa gravou no
meio do caminho, a API responde 409 com o que esta valendo, e o aparelho
junta as duas listas (js/base/sincronia.js) antes de tentar de novo. Assim o
relogio de cada aparelho nao interfere e ninguem apaga o que nao viu.

As fotos dos produtos ficam numa tabela propria, uma linha por foto. Foto
nao se edita: trocar a foto gera um codigo novo e apaga o antigo.

Configuracao, por variavel de ambiente (no servidor: /etc/calcula-ai.env):
  CALCULA_CHAVE              chave de acesso dos aparelhos. Sem ela a API nao atende.
  CALCULA_CHAVE_FATIAMENTO   chave do programa que manda as pecas fatiadas. So
                             serve para isso: nao le nem muda os dados do app.
  CALCULA_BANCO              caminho do banco.
"""
import contextlib
import hmac
import json
import os
import pathlib
import re
import sqlite3
import time

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.responses import JSONResponse

import calculos

BANCO = pathlib.Path(os.environ.get("CALCULA_BANCO", "/opt/calcula-ai/dados/calcula.db"))
CHAVE = os.environ.get("CALCULA_CHAVE", "")
CHAVE_FATIAMENTO = os.environ.get("CALCULA_CHAVE_FATIAMENTO", "")

LISTAS = {"rolos", "produtos", "registros", "movimentos", "despesas", "impressoras",
          "clientes", "pedidos", "pagamentos"}
OBJETOS = {"negocio", "ajustes"}
COLECOES = LISTAS | OBJETOS

# Hoje a maior colecao tem uns 10 KB. O limite e folgado, so contra engano.
COLECAO_MAX_BYTES = 5 * 1024 * 1024
CALCULO_MAX_BYTES = 256 * 1024
# O navegador ja reduz a foto para ~600 px antes de mandar (30 a 60 KB).
FOTO_MAX_BYTES = 2 * 1024 * 1024
FOTO_TIPOS = {"image/webp", "image/jpeg", "image/png"}
CODIGO = re.compile(r"[A-Za-z0-9_-]{1,64}")


@contextlib.contextmanager
def conexao():
    """Abre, confirma no fim (ou desfaz, se deu erro) e fecha."""
    BANCO.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(BANCO, timeout=10)
    try:
        with c:
            yield c
    finally:
        c.close()


def preparar_banco() -> None:
    """Cria as tabelas num banco novo. Banco antigo muda so por migracao."""
    with conexao() as c:
        novo = not c.execute("select 1 from sqlite_master where type = 'table' and name = 'colecoes'").fetchone()
        c.execute("""create table if not exists colecoes (
                       nome text primary key,
                       dados text not null,
                       atualizado_em integer not null,
                       versao integer not null default 1)""")
        c.execute("""create table if not exists fotos (
                       id text primary key,
                       tipo text not null,
                       dados blob not null,
                       atualizado_em integer not null)""")
        if novo:
            c.execute("""create table calculos (
                           id text primary key,
                           pasta text not null unique collate nocase,
                           estado text not null,
                           produto_id text,
                           arquivos text not null,
                           base text not null,
                           respondido text,
                           versao integer not null,
                           criado_em integer not null,
                           atualizado_em integer not null)""")
        colunas = {linha[1] for linha in c.execute("pragma table_info(colecoes)")}
        tem_calculos = c.execute("pragma table_info(calculos)").fetchone()
    if "versao" not in colunas:
        raise RuntimeError("banco antigo: rode servidor/migracoes/001_versao.py ida antes de subir a API")
    if not tem_calculos:
        raise RuntimeError("banco antigo: rode servidor/migracoes/002_calculos.py ida antes de subir a API")


preparar_banco()


# ------------------------------------------------------------------ Entrada

def _conferir_chave(recebida: str, certa: str) -> None:
    if not certa:
        raise HTTPException(status_code=503, detail="o servidor esta sem chave de acesso configurada")
    if not hmac.compare_digest(recebida.encode(), certa.encode()):
        raise HTTPException(status_code=401, detail="chave de acesso ausente ou errada")


def exigir_chave(x_chave: str = Header(default="")) -> None:
    _conferir_chave(x_chave, CHAVE)


def exigir_chave_fatiamento(x_chave: str = Header(default="")) -> None:
    _conferir_chave(x_chave, CHAVE_FATIAMENTO)


async def corpo_limitado(request: Request, limite: int) -> bytes:
    """Le o corpo aos poucos e desiste assim que passa do limite."""
    partes, total = [], 0
    async for parte in request.stream():
        total += len(parte)
        if total > limite:
            raise HTTPException(status_code=413, detail="envio grande demais")
        partes.append(parte)
    return b"".join(partes)


def _numero_invalido(texto: str):
    raise ValueError(f"numero invalido: {texto}")


async def ler_json(request: Request, limite: int):
    bruto = await corpo_limitado(request, limite)
    try:
        return json.loads(bruto, parse_constant=_numero_invalido)
    except ValueError:
        raise HTTPException(status_code=400, detail="o envio nao e um JSON valido")


def conferir(nome: str, dados) -> None:
    """Recusa o que quebraria as telas: tipo errado ou item sem codigo."""
    if nome in OBJETOS:
        if not isinstance(dados, dict):
            raise HTTPException(status_code=422, detail=f"{nome} precisa ser um objeto")
        return
    if not isinstance(dados, list):
        raise HTTPException(status_code=422, detail=f"{nome} precisa ser uma lista")
    vistos = set()
    for i, item in enumerate(dados):
        codigo = item.get("id") if isinstance(item, dict) else None
        if not isinstance(codigo, str) or not CODIGO.fullmatch(codigo):
            raise HTTPException(status_code=422, detail=f"{nome}: item {i + 1} sem codigo valido")
        if codigo in vistos:
            raise HTTPException(status_code=422, detail=f"{nome}: codigo repetido no item {i + 1}")
        vistos.add(codigo)


# ------------------------------------------------------------------- Rotas

app = FastAPI(title="Calcula.AI", docs_url=None, redoc_url=None, openapi_url=None)
rotas = APIRouter(prefix="/api", dependencies=[Depends(exigir_chave)])


@app.get("/api/saude")
def saude():
    """Unica rota sem chave: so diz que a API esta no ar."""
    return {"ok": True, "hora": int(time.time() * 1000)}


@rotas.get("/estado")
def estado():
    """Tudo que o servidor tem, com a versao de cada colecao."""
    with conexao() as c:
        linhas = c.execute("select nome, dados, atualizado_em, versao from colecoes").fetchall()
    return {nome: {"dados": json.loads(dados), "atualizadoEm": quando, "versao": versao}
            for nome, dados, quando, versao in linhas}


@rotas.get("/backup")
def backup():
    """Hora do ultimo backup, que o backup.sh deixa anotada ao lado do banco."""
    try:
        return {"ultimo": int((BANCO.parent / "ultimo-backup").read_text().strip()) * 1000}
    except (OSError, ValueError):
        return {"ultimo": None}


@rotas.put("/colecao/{nome}")
async def gravar(nome: str, request: Request):
    """
    Grava uma colecao inteira. O corpo traz {dados, base}, em que base e a
    versao que o aparelho conhecia (0 = nunca viu esta colecao).
    """
    if nome not in COLECOES:
        raise HTTPException(status_code=404, detail="colecao desconhecida")
    envio = await ler_json(request, COLECAO_MAX_BYTES)
    base = envio.get("base") if isinstance(envio, dict) else None
    if not isinstance(base, int) or isinstance(base, bool) or "dados" not in envio:
        raise HTTPException(status_code=422, detail="faltou dizer os dados e a versao de partida")
    dados = envio["dados"]
    conferir(nome, dados)

    texto = json.dumps(dados, ensure_ascii=False)
    quando = int(time.time() * 1000)
    with conexao() as c:
        # Trava a escrita antes de conferir: dois envios juntos entram em fila.
        c.execute("begin immediate")
        atual = c.execute("select dados, atualizado_em, versao from colecoes where nome = ?",
                          (nome,)).fetchone()
        versao = atual[2] if atual else 0
        if base != versao:
            return JSONResponse(status_code=409, content={
                "detail": "outro aparelho gravou antes",
                "dados": json.loads(atual[0]) if atual else None,
                "atualizadoEm": atual[1] if atual else 0,
                "versao": versao})
        c.execute("""insert into colecoes (nome, dados, atualizado_em, versao)
                     values (?, ?, ?, ?)
                     on conflict(nome) do update set
                       dados = excluded.dados,
                       atualizado_em = excluded.atualizado_em,
                       versao = excluded.versao""",
                  (nome, texto, quando, versao + 1))
    return {"ok": True, "versao": versao + 1, "atualizadoEm": quando}


def _id_de_foto(foto_id: str) -> str:
    if not CODIGO.fullmatch(foto_id):
        raise HTTPException(status_code=400, detail="codigo de foto invalido")
    return foto_id


@rotas.get("/foto/{foto_id}")
def ler_foto(foto_id: str):
    with conexao() as c:
        linha = c.execute("select tipo, dados from fotos where id = ?",
                          (_id_de_foto(foto_id),)).fetchone()
    if not linha:
        raise HTTPException(status_code=404, detail="foto nao encontrada")
    tipo, dados = linha
    # A foto de um codigo nunca muda, entao o navegador pode guardar.
    return Response(content=dados, media_type=tipo,
                    headers={"Cache-Control": "private, max-age=31536000, immutable",
                             "X-Content-Type-Options": "nosniff"})


@rotas.put("/foto/{foto_id}")
async def gravar_foto(foto_id: str, request: Request):
    """Recebe a imagem crua no corpo, com o tipo no Content-Type."""
    foto_id = _id_de_foto(foto_id)
    tipo = (request.headers.get("content-type") or "").split(";")[0].strip()
    if tipo not in FOTO_TIPOS:
        raise HTTPException(status_code=415, detail="mande WebP, JPEG ou PNG")
    dados = await corpo_limitado(request, FOTO_MAX_BYTES)
    if not dados:
        raise HTTPException(status_code=400, detail="foto vazia")
    quando = int(time.time() * 1000)
    with conexao() as c:
        c.execute("""insert into fotos (id, tipo, dados, atualizado_em)
                     values (?, ?, ?, ?)
                     on conflict(id) do update set
                       tipo = excluded.tipo,
                       dados = excluded.dados,
                       atualizado_em = excluded.atualizado_em""",
                  (foto_id, tipo, dados, quando))
    return {"ok": True, "bytes": len(dados)}


@rotas.delete("/foto/{foto_id}")
def apagar_foto(foto_id: str):
    with conexao() as c:
        c.execute("delete from fotos where id = ?", (_id_de_foto(foto_id),))
    return {"ok": True}


# ---------------------------------------- Calculos que chegam do fatiador
# Quem entra com a chave de fatiamento so entrega. Ler, responder e descartar
# sao rotas dos aparelhos.

@app.post("/api/integracoes/fatiamento", dependencies=[Depends(exigir_chave_fatiamento)])
async def receber_fatiamento(request: Request):
    try:
        envio = calculos.limpar(await ler_json(request, CALCULO_MAX_BYTES))
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    with conexao() as c:
        c.execute("begin immediate")

        def produto_existe(codigo):
            linha = c.execute("select dados from colecoes where nome = 'produtos'").fetchone()
            return any(p["id"] == codigo for p in json.loads(linha[0])) if linha else False

        return calculos.receber(c, envio, produto_existe, int(time.time() * 1000))


@rotas.get("/calculos")
def ler_calculos():
    with conexao() as c:
        return calculos.listar(c)


def _calculo_da_versao(c, codigo: str, versao):
    """O calculo pode ter mudado desde que a tela abriu: ai a resposta nao vale."""
    x = calculos.ler(c, codigo)
    if not x or x["estado"] != "esperando":
        raise HTTPException(status_code=404, detail="este calculo ja foi respondido")
    if x["versao"] != versao:
        raise HTTPException(status_code=409, detail="a peca foi fatiada de novo")
    return x


@rotas.put("/calculos/{codigo}")
async def ligar_calculo(codigo: str, request: Request):
    """{versao, produtoId, escolha}: o calculo virou (ou atualizou) um produto."""
    envio = await ler_json(request, CALCULO_MAX_BYTES)
    produto = envio.get("produtoId") if isinstance(envio, dict) else None
    if not isinstance(produto, str) or not CODIGO.fullmatch(produto) or not isinstance(envio.get("escolha"), dict):
        raise HTTPException(status_code=422, detail="faltou dizer o produto e as escolhas")
    with conexao() as c:
        c.execute("begin immediate")
        calculos.ligar(c, _calculo_da_versao(c, codigo, envio.get("versao")), produto, envio["escolha"],
                       int(time.time() * 1000))
    return {"ok": True}


@rotas.delete("/calculos/{codigo}")
def descartar_calculo(codigo: str, versao: int):
    """Foi so um calculo: some do banco, sem historico."""
    with conexao() as c:
        c.execute("begin immediate")
        calculos.descartar(c, _calculo_da_versao(c, codigo, versao))
    return {"ok": True}


app.include_router(rotas)
