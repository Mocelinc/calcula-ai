"""
Migracao 002: calculos que chegam do fatiador e esperam uma resposta.

  python3 002_calculos.py ida   <banco>    cria a tabela
  python3 002_calculos.py volta <banco>    remove a tabela (e os calculos em espera)

Nao toca nas outras tabelas. Pode rodar duas vezes sem problema. Pare a API antes.
"""
import sqlite3
import sys

TABELA = """create table calculos (
  id text primary key,
  pasta text not null unique collate nocase,
  estado text not null,
  produto_id text,
  arquivos text not null,
  base text not null,
  respondido text,
  versao integer not null,
  criado_em integer not null,
  atualizado_em integer not null)"""


def migrar(sentido, caminho):
    c = sqlite3.connect(f"file:{caminho}?mode=rw", uri=True, isolation_level=None)
    try:
        c.execute("begin immediate")
        tem = c.execute("select 1 from sqlite_master where type = 'table' and name = 'calculos'").fetchone()
        if sentido == "ida" and not tem:
            c.execute(TABELA)
        elif sentido == "volta" and tem:
            c.execute("drop table calculos")
        else:
            c.execute("rollback")
            return "nada a fazer"
        c.execute("commit")
        return f"{sentido} ok"
    finally:
        c.close()


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("ida", "volta"):
        raise SystemExit(__doc__)
    print(migrar(sys.argv[1], sys.argv[2]))
