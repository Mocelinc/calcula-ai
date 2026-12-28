"""
Migracao 003: codigo do rolo em campo proprio e custo do filamento congelado.

  python3 003_filamento.py ida   <banco>
  python3 003_filamento.py volta <banco>

ida    cada rolo ganha "codigo" (o P01 que ja esta escrito no nome) e cada
       filamento de cada impressao ganha "custoG", o custo por grama de hoje.
       Assim, trocar o preco de um rolo nao muda mais o passado.
volta  tira esses campos. Impressao desfeita o app antigo contaria como feita:
       ela sai da lista e fica na tabela retirados_003, e a ida a devolve.
       Os acertos de balanca ficam no banco, mas o app antigo nao os enxerga: a
       volta avisa em quais rolos o saldo da tela vai mudar.

O saldo de cada rolo e conferido antes e depois. Se um so nao bater, desfaz tudo.
Pode rodar duas vezes sem problema. Pare a API antes.
"""
import json
import re
import sqlite3
import sys
import time

CODIGO = re.compile(r"(P\d{1,4})\b", re.I)


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def saldos(d, com_acertos=True):
    """A mesma conta de js/modulos/filamentos/regras.js."""
    saldo = {r["id"]: num(r.get("pesoInicialG")) for r in d["rolos"]}
    for reg in d["registros"]:
        fils = reg.get("filamentos") or ([{"roloId": reg["roloId"], "pesoUnitG": reg.get("pesoUnitG")}] if reg.get("roloId") else [])
        for f in fils:
            if f.get("roloId") in saldo and not reg.get("desfeitoEm"):
                saldo[f["roloId"]] -= num(f.get("pesoUnitG")) * max(1, num(reg.get("qtd")))
    for m in d["movimentos"] if com_acertos else []:
        if m.get("roloId") in saldo and not m.get("desfeitoEm"):
            saldo[m["roloId"]] += num(m.get("gramas"))
    return {k: round(v, 6) for k, v in saldo.items()}


def ler(c):
    d = {n: json.loads(t) for n, t in c.execute("select nome, dados from colecoes")}
    return {n: d.get(n, []) for n in ("rolos", "registros", "movimentos")}


def tem_retirados(c):
    return c.execute("select 1 from sqlite_master where type = 'table' and name = 'retirados_003'").fetchone()


def ida(c, d):
    custo = {}
    for r in d["rolos"]:
        peso = num(r.get("pesoInicialG"))
        custo[r["id"]] = num(r.get("custoTotal")) / peso if peso > 0 else 0
        m = CODIGO.match(r.get("nome") or "")
        if m and not r.get("codigo"):
            r["codigo"] = m[1].upper()
    if tem_retirados(c):
        ja = {r["id"] for r in d["registros"]}
        d["registros"] += [r for (t,) in c.execute("select dados from retirados_003") for r in [json.loads(t)] if r["id"] not in ja]
        c.execute("drop table retirados_003")
    for reg in d["registros"]:
        for f in reg.get("filamentos") or []:
            if "custoG" not in f and f.get("roloId") in custo:
                f["custoG"] = custo[f["roloId"]]


def volta(c, d):
    for r in d["rolos"]:
        r.pop("codigo", None)
    fora = [r for r in d["registros"] if r.get("desfeitoEm")]
    if fora:
        c.execute("create table if not exists retirados_003 (dados text not null)")
        c.executemany("insert into retirados_003 values (?)", [(json.dumps(r, ensure_ascii=False),) for r in fora])
    d["registros"] = [r for r in d["registros"] if not r.get("desfeitoEm")]
    for reg in d["registros"]:
        for f in reg.get("filamentos") or []:
            f.pop("custoG", None)


def migrar(sentido, caminho):
    c = sqlite3.connect(f"file:{caminho}?mode=rw", uri=True, isolation_level=None)
    try:
        c.execute("begin immediate")
        d = ler(c)
        antes, texto = saldos(d), {n: json.dumps(d[n], ensure_ascii=False) for n in d}
        (ida if sentido == "ida" else volta)(c, d)
        if saldos(d) != antes:
            c.execute("rollback")
            raise SystemExit("o saldo de um rolo mudou durante a migracao: desfeita")
        mudou = [n for n in d if json.dumps(d[n], ensure_ascii=False) != texto[n]]
        if not mudou:
            c.execute("rollback")
            return "nada a fazer"
        for n in mudou:
            c.execute("update colecoes set dados = ?, versao = versao + 1, atualizado_em = ? where nome = ?",
                      (json.dumps(d[n], ensure_ascii=False), int(time.time() * 1000), n))
        c.execute("commit")
        aviso = ""
        if sentido == "volta":
            sem = saldos(d, com_acertos=False)
            nomes = {r["id"]: r.get("nome") for r in d["rolos"]}
            aviso = "".join(f"\n  {nomes[k]}: {antes[k]:g} g vira {sem[k]:g} g no app antigo" for k in antes if sem[k] != antes[k])
        return f"{sentido} ok, saldo de {len(antes)} rolos conferido" + aviso
    finally:
        c.close()


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("ida", "volta"):
        raise SystemExit(__doc__)
    print(migrar(sys.argv[1], sys.argv[2]))
