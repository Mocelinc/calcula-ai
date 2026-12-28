"""
Copia para este PC o backup que o servidor faz todo dia.

  python copiar_backup.py <pasta de destino> <usuario@endereco> [outro endereco...]

Tenta os enderecos na ordem, entra com a chave SSH deste usuario do Windows
e so guarda a copia depois de abrir o banco e conferir que ele esta inteiro.
Mantem as 30 copias mais novas. O que aconteceu fica em copia.log.

Nao use uma pasta do OneDrive: o backup tem nomes de clientes e a
configuracao do servidor.
"""
import datetime
import pathlib
import re
import sqlite3
import subprocess
import sys
import tarfile
import tempfile

REMOTO = "/opt/backups"
NOME = re.compile(r"servidor-\d{4}-\d{2}-\d{2}\.tar\.gz")
BANCO = "opt/calcula-ai/dados/calcula.db"
GUARDAR = 30
SSH = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"]
SEM_JANELA = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def rodar(*args, limite=600):
    r = subprocess.run(args, capture_output=True, text=True, errors="replace", timeout=limite,
                       stdin=subprocess.DEVNULL, creationflags=SEM_JANELA)
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip()[-300:] or f"{args[0]} saiu com {r.returncode}")
    return r.stdout


def conferir(arquivo):
    """Restaura o banco numa pasta temporaria e devolve quantas colecoes tem."""
    with tempfile.TemporaryDirectory(prefix="calcula_") as tmp:
        with tarfile.open(arquivo) as t:
            origem = t.extractfile(BANCO)
            banco = pathlib.Path(tmp) / "calcula.db"
            banco.write_bytes(origem.read())
        c = sqlite3.connect(banco)
        try:
            if c.execute("pragma integrity_check").fetchone()[0] != "ok":
                raise RuntimeError("o banco dentro do backup esta com defeito")
            n = c.execute("select count(*) from colecoes").fetchone()[0]
        finally:
            c.close()
    if not n:
        raise RuntimeError("o banco dentro do backup esta vazio")
    return n


def copiar(destino, servidor):
    nomes = sorted(n for n in rodar("ssh", *SSH, servidor, f"ls {REMOTO}").split() if NOME.fullmatch(n))
    if not nomes:
        raise RuntimeError("nenhum backup no servidor")
    novo = nomes[-1]
    final = destino / novo
    if final.exists():
        return f"{novo}: ja estava aqui"
    parcial = destino / (novo + ".parcial")
    try:
        rodar("scp", "-q", *SSH, f"{servidor}:{REMOTO}/{novo}", str(parcial))
        n = conferir(parcial)
        parcial.replace(final)
    finally:
        parcial.unlink(missing_ok=True)
    velhos = sorted(p for p in destino.iterdir() if NOME.fullmatch(p.name))[:-GUARDAR]
    for p in velhos:
        p.unlink()
    return f"{novo}: copiado e conferido ({n} colecoes)"


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    destino = pathlib.Path(sys.argv[1])
    destino.mkdir(parents=True, exist_ok=True)
    erros = []
    for servidor in sys.argv[2:]:
        try:
            resultado, codigo = copiar(destino, servidor), 0
            break
        except Exception as e:
            erros.append(f"{servidor}: {e}")
    else:
        resultado, codigo = "FALHOU. " + " | ".join(erros), 1
    linha = f"{datetime.datetime.now():%d/%m/%Y %H:%M} {resultado}"
    with open(destino / "copia.log", "a", encoding="utf-8") as f:
        f.write(linha + "\n")
    if sys.stdout:
        print(linha)
    raise SystemExit(codigo)


if __name__ == "__main__":
    main()
