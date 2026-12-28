"""
Calcula.AI — calculos que chegam do fatiador
============================================
O programa do PC (pc/enviar.py) manda tempo e gramas de cada peca. Aqui isso
vira um CALCULO, um por pasta, que espera a resposta de quem usa:

  esperando   ainda sem resposta
  produto     ligado a um produto
  (apagado)   "foi so um calculo": a linha sai do banco, sem historico

Nada neste arquivo mexe em produto. Quem cria ou atualiza produto e o app,
depois do sim. Aqui so se decide se vale a pena perguntar (de novo).

Colunas da tabela:
  arquivos     {nome do 3MF: tempo, gramas e mesas}
  base         totais da ultima pergunta ou resposta. A comparacao e com ela, e
               nao com o envio anterior: senao dez mudancas de 5% passariam caladas
  respondido   totais e escolhas de quando foi ligado a um produto
"""
import json
import math
import re
import secrets

AVULSO = "avulso:"          # arquivo solto, jogado no icone. ":" nao existe em nome de pasta no Windows
MUDANCA = 0.15
SITUACOES = ("ok", "erro", "retirado")


# ------------------------------------------------------- Conferir o envio

def _texto(v, limite=200):
    if not isinstance(v, str) or not v.strip():
        raise ValueError("texto vazio ou ausente")
    return v.strip()[:limite]


def _numero(v, maximo=10_000_000):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not 0 <= v <= maximo:
        raise ValueError(f"numero invalido: {v!r}"[:80])
    return v


def _lista(v, limite):
    if not isinstance(v, list) or len(v) > limite:
        raise ValueError("lista ausente ou grande demais")
    return v


def _mesa(m):
    filamentos = [{"material": _texto(f["material"], 40) if f.get("material") else None,
                   "cor": f["cor"] if isinstance(f.get("cor"), str) and re.fullmatch(r"#[0-9A-F]{6}", f["cor"]) else None,
                   "gramas": _numero(f["gramas"])} for f in _lista(m["filamentos"], 64)]
    if not filamentos:
        raise ValueError("mesa sem filamento")
    return {"mesa": int(_numero(m["mesa"], 1000)), "segundos": _numero(m["segundos"]), "gramas": _numero(m["gramas"]),
            "pecas": [_texto(p, 120) for p in _lista(m["pecas"], 1000)][:40], "filamentos": filamentos}


def limpar(envio):
    """So passa o que e conhecido e faz sentido. O resto levanta ValueError."""
    try:
        if envio["formato"] != 1 or envio["situacao"] not in SITUACOES:
            raise ValueError("formato ou situacao desconhecida")
        mesas = [_mesa(m) for m in _lista(envio["mesas"], 200)]
        if (envio["situacao"] == "ok") != bool(mesas):
            raise ValueError("as mesas nao combinam com a situacao")
        anterior = envio.get("anterior")
        if anterior is not None:
            anterior = {"produto": _texto(anterior["produto"]), "arquivo": _texto(anterior["arquivo"]),
                        "pasta_existe": anterior["pasta_existe"] is True, "igual": anterior["igual"] is True}
        return {"produto": _texto(envio["produto"]), "arquivo": _texto(envio["arquivo"]),
                "situacao": envio["situacao"], "assinatura": _texto(envio["assinatura"], 80), "anterior": anterior,
                "bico": None if envio.get("bico") is None else _numero(envio["bico"], 10), "mesas": mesas,
                "erros": [_texto(x, 300) for x in _lista(envio["erros"], 100)][:5],
                "avisos": [_texto(x, 300) for x in _lista(envio["avisos"], 100)][:20]}
    except (KeyError, TypeError, AttributeError) as e:
        raise ValueError(f"envio incompleto: {e!r}"[:200])


# ----------------------------------------------------------------- Contas

def totais(arquivos):
    mesas = [m for a in arquivos.values() for m in a["mesas"]]
    return {"segundos": sum(m["segundos"] for m in mesas), "gramas": round(sum(m["gramas"] for m in mesas), 2),
            "materiais": sorted({f["material"] or "" for m in mesas for f in m["filamentos"]}),
            "bicos": sorted({a["bico"] for a in arquivos.values() if a["bico"] is not None}),
            "arquivos": sorted(n for n, a in arquivos.items() if a["mesas"])}


def mudou_muito(antes, agora):
    """Tempo ou gramas 15% diferentes, outro material, outro bico ou arquivo novo."""
    return (any(abs(agora[k] - antes[k]) > MUDANCA * antes[k] for k in ("segundos", "gramas"))
            or any(antes[k] != agora[k] for k in ("materiais", "bicos"))
            or not set(agora["arquivos"]) <= set(antes["arquivos"]))


# ------------------------------------------------------------------ Banco
# Todas recebem uma conexao com a escrita ja travada (begin immediate).

COLUNAS = "id, pasta, estado, produto_id, arquivos, base, respondido, versao, criado_em, atualizado_em"


def _linha(r):
    if not r:
        return None
    x = dict(zip(COLUNAS.split(", "), r))
    for k in ("arquivos", "base", "respondido"):
        x[k] = json.loads(x[k]) if x[k] else None
    return x


def _da_pasta(c, pasta):
    return _linha(c.execute(f"select {COLUNAS} from calculos where pasta = ?", (pasta,)).fetchone())


def _guardar(c, x, agora):
    x.update(versao=x["versao"] + 1, atualizado_em=agora)
    valores = [json.dumps(x[k], ensure_ascii=False) if k in ("arquivos", "base", "respondido") and x[k] is not None
               else x[k] for k in COLUNAS.split(", ")]
    c.execute(f"insert or replace into calculos ({COLUNAS}) values ({', '.join('?' * len(valores))})", valores)


def _tirar(c, x, nome, agora):
    """Arquivo que deixou de ser FINAL. Calculo vazio que ninguem respondeu some junto."""
    x["arquivos"].pop(nome, None)
    if not x["arquivos"] and x["estado"] == "esperando":
        c.execute("delete from calculos where id = ?", (x["id"],))
        return
    x["base"] = totais(x["arquivos"])       # sair arquivo nao e novidade a perguntar
    _guardar(c, x, agora)


def _trocar_nome(x, de, para):
    if de != para and de in x["arquivos"]:
        x["arquivos"][para] = x["arquivos"].pop(de)
        x["base"]["arquivos"] = sorted({para if n == de else n for n in x["base"]["arquivos"]})


def receber(c, e, produto_existe, agora):
    """
    Guarda um arquivo fatiado. Devolve {resultado, calculo, perguntar}, em que
    perguntar diz ao PC se vale abrir o app.
    """
    def resposta(resultado, x=None, perguntar=False):
        return {"resultado": resultado, "calculo": x["id"] if x else None, "perguntar": perguntar}

    nome, ant = e["arquivo"], e["anterior"]
    x = _da_pasta(c, e["produto"])
    if ant:
        velha = _da_pasta(c, ant["produto"])
        if velha and not x and not ant["pasta_existe"]:
            velha["pasta"], x = e["produto"], velha                 # a pasta inteira mudou de nome
        elif velha and x and velha["id"] != x["id"] or velha and not x:
            _tirar(c, velha, ant["arquivo"], agora)                 # so este arquivo foi para outra pasta
        elif not velha and not x and ant["igual"]:
            return resposta("sem_mudanca")                          # ja tinha sido descartado: so mudou de nome
        if x:
            _trocar_nome(x, ant["arquivo"], nome)

    if e["situacao"] == "retirado":
        if not x or nome not in x["arquivos"]:
            return resposta("sem_mudanca", x)
        _tirar(c, x, nome, agora)
        return resposta("atualizado", x)

    avulso = e["produto"].startswith(AVULSO)                        # jogou no icone: sempre quer ver
    guardado = x["arquivos"].get(nome) if x else None
    if guardado and guardado["assinatura"] == e["assinatura"] and not ant and not avulso:
        return resposta("sem_mudanca", x)

    if e["situacao"] == "erro":     # os numeros de antes ficam; o problema aparece como aviso
        novo = {**(guardado or {"bico": None, "mesas": [], "avisos": []}),
                "problema": e["erros"][0] if e["erros"] else "nao foi possivel fatiar"}
    else:
        novo = {"bico": e["bico"], "mesas": e["mesas"], "avisos": e["avisos"], "problema": None}
    novo["assinatura"] = e["assinatura"]

    if not x:
        arquivos = {nome: novo}
        x = {"id": "calc_" + secrets.token_hex(8), "pasta": e["produto"], "estado": "esperando", "produto_id": None,
             "arquivos": arquivos, "base": totais(arquivos), "respondido": None, "versao": 0, "criado_em": agora}
        _guardar(c, x, agora)
        return resposta("criado", x, e["situacao"] == "ok")

    x["arquivos"][nome] = novo
    perguntar = False
    if e["situacao"] == "ok":
        total = totais(x["arquivos"])
        orfao = x["estado"] == "produto" and not produto_existe(x["produto_id"])
        if orfao:                                                   # o produto foi excluido no app
            x.update(produto_id=None, respondido=None)
        perguntar = avulso or orfao or mudou_muito(x["base"], total)
        if perguntar:
            x.update(estado="esperando", base=total)
    _guardar(c, x, agora)
    return resposta("atualizado", x, perguntar)


def listar(c):
    """Os que esperam resposta, do mais novo para o mais antigo."""
    linhas = c.execute(f"select {COLUNAS} from calculos where estado = 'esperando' order by atualizado_em desc")
    return [{"id": x["id"], "nome": x["pasta"].removeprefix(AVULSO), "versao": x["versao"],
             "produtoId": x["produto_id"], "respondido": x["respondido"], "atualizadoEm": x["atualizado_em"],
             "arquivos": [{"nome": n, **{k: a[k] for k in ("bico", "mesas", "avisos", "problema")}}
                          for n, a in sorted(x["arquivos"].items())]}
            for x in map(_linha, linhas.fetchall())]


def ler(c, codigo):
    return _linha(c.execute(f"select {COLUNAS} from calculos where id = ?", (codigo,)).fetchone())


def ligar(c, x, produto_id, escolha, agora):
    total = totais(x["arquivos"])
    x.update(estado="produto", produto_id=produto_id, base=total, respondido={"totais": total, "escolha": escolha})
    _guardar(c, x, agora)


def descartar(c, x):
    c.execute("delete from calculos where id = ?", (x["id"],))
