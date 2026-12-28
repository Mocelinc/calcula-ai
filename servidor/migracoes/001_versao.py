"""
Migracao 001: numero de versao em cada colecao.

  python3 001_versao.py ida   <banco>    adiciona a coluna
  python3 001_versao.py volta <banco>    remove a coluna

Os dados nao mudam em nenhum dos dois sentidos, e o script confere isso.
Pode rodar duas vezes sem problema. Pare a API antes.
"""
import hashlib
import sqlite3
import sys


def resumo(c):
    return [(n, hashlib.sha256(d.encode()).hexdigest(), q)
            for n, d, q in c.execute("select nome, dados, atualizado_em from colecoes order by nome")]


def migrar(sentido, caminho):
    c = sqlite3.connect(f"file:{caminho}?mode=rw", uri=True, isolation_level=None)
    try:
        c.execute("begin immediate")
        antes = resumo(c)
        tem = "versao" in {linha[1] for linha in c.execute("pragma table_info(colecoes)")}
        if sentido == "ida" and not tem:
            c.execute("alter table colecoes add column versao integer not null default 1")
        elif sentido == "volta" and tem:
            c.execute("alter table colecoes drop column versao")
        else:
            c.execute("rollback")
            return "nada a fazer"
        if resumo(c) != antes:
            c.execute("rollback")
            raise SystemExit("os dados mudaram durante a migracao: desfeita")
        c.execute("commit")
        return f"{sentido} ok, {len(antes)} colecoes intactas"
    finally:
        c.close()


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("ida", "volta"):
        raise SystemExit(__doc__)
    print(migrar(sys.argv[1], sys.argv[2]))
