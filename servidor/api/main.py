"""
Calcula.AI — API de dados
=========================
Guarda as colecoes do app (rolos, produtos, registros, despesas e ajustes)
num SQLite, para o celular e o PC enxergarem os mesmos dados.

O desenho e proposital de simples: cada colecao e gravada inteira, com a
hora da ultima alteracao. Sao dezenas de registros, nao milhares, entao
nao compensa sincronizar item a item. Quem tiver a versao mais nova vence.

As fotos dos produtos ficam numa tabela propria, uma linha por foto. Foto
nao se edita: trocar a foto gera um codigo novo e apaga o antigo.
"""
import json
import pathlib
import re
import sqlite3
import time
from typing import Any

from fastapi import FastAPI, HTTPException, Request, Response
from pydantic import BaseModel

BANCO = pathlib.Path("/opt/calcula-ai/dados/calcula.db")
COLECOES = {"rolos", "produtos", "registros", "despesas", "negocio",
            "impressoras", "ajustes"}

# O navegador ja reduz a foto para ~600 px antes de mandar (30 a 60 KB).
# O limite e folgado, so para ninguem encher o disco por engano.
FOTO_MAX_BYTES = 2 * 1024 * 1024
FOTO_TIPOS = {"image/webp", "image/jpeg", "image/png"}
FOTO_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

app = FastAPI(title="Calcula.AI", docs_url="/api/docs", openapi_url="/api/openapi.json")


def conexao() -> sqlite3.Connection:
    BANCO.parent.mkdir(parents=True, exist_ok=True)
    c = sqlite3.connect(BANCO, timeout=10)
    c.execute("""create table if not exists colecoes (
                   nome text primary key,
                   dados text not null,
                   atualizado_em integer not null)""")
    c.execute("""create table if not exists fotos (
                   id text primary key,
                   tipo text not null,
                   dados blob not null,
                   atualizado_em integer not null)""")
    return c


class Envio(BaseModel):
    dados: Any
    atualizadoEm: int | None = None


@app.get("/api/saude")
def saude():
    """Serve para o site descobrir se o servidor esta no ar."""
    return {"ok": True, "hora": int(time.time() * 1000)}


@app.get("/api/estado")
def estado():
    """Tudo que o servidor tem, com a hora de cada colecao."""
    with conexao() as c:
        linhas = c.execute("select nome, dados, atualizado_em from colecoes").fetchall()
    return {nome: {"dados": json.loads(dados), "atualizadoEm": quando}
            for nome, dados, quando in linhas}


@app.put("/api/colecao/{nome}")
def gravar(nome: str, envio: Envio):
    """Grava uma colecao inteira. A hora vem do cliente, ou e a de agora."""
    if nome not in COLECOES:
        raise HTTPException(status_code=400, detail=f"colecao desconhecida: {nome}")
    quando = envio.atualizadoEm or int(time.time() * 1000)
    with conexao() as c:
        c.execute("""insert into colecoes (nome, dados, atualizado_em)
                     values (?, ?, ?)
                     on conflict(nome) do update set
                       dados = excluded.dados,
                       atualizado_em = excluded.atualizado_em""",
                  (nome, json.dumps(envio.dados, ensure_ascii=False), quando))
    return {"ok": True, "atualizadoEm": quando}


def _id_de_foto(foto_id: str) -> str:
    if not FOTO_ID.match(foto_id):
        raise HTTPException(status_code=400, detail="codigo de foto invalido")
    return foto_id


@app.get("/api/foto/{foto_id}")
def ler_foto(foto_id: str):
    """Devolve a imagem pronta para um <img>."""
    with conexao() as c:
        linha = c.execute("select tipo, dados from fotos where id = ?",
                          (_id_de_foto(foto_id),)).fetchone()
    if not linha:
        raise HTTPException(status_code=404, detail="foto nao encontrada")
    tipo, dados = linha
    # A foto de um codigo nunca muda, entao o navegador pode guardar.
    return Response(content=dados, media_type=tipo,
                    headers={"Cache-Control": "private, max-age=31536000, immutable"})


@app.put("/api/foto/{foto_id}")
async def gravar_foto(foto_id: str, request: Request):
    """Recebe a imagem crua no corpo, com o tipo no Content-Type."""
    foto_id = _id_de_foto(foto_id)
    tipo = (request.headers.get("content-type") or "").split(";")[0].strip()
    if tipo not in FOTO_TIPOS:
        raise HTTPException(status_code=415, detail="mande WebP, JPEG ou PNG")
    dados = await request.body()
    if not dados:
        raise HTTPException(status_code=400, detail="foto vazia")
    if len(dados) > FOTO_MAX_BYTES:
        raise HTTPException(status_code=413, detail="foto grande demais")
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


@app.delete("/api/foto/{foto_id}")
def apagar_foto(foto_id: str):
    with conexao() as c:
        c.execute("delete from fotos where id = ?", (_id_de_foto(foto_id),))
    return {"ok": True}
