"""
Sobe o site e a API juntos no PC, com um banco descartavel. Nunca usa o
banco de verdade.

  python testes/servidor_local.py [porta]

Precisa das mesmas bibliotecas do servidor (fastapi e uvicorn). A chave de
acesso daqui e "chave-de-teste", e a de fatiamento, "chave-de-fatiamento".
"""
import os
import pathlib
import sys
import tempfile

RAIZ = pathlib.Path(__file__).resolve().parent.parent
os.environ.setdefault("CALCULA_BANCO", os.path.join(tempfile.mkdtemp(prefix="calcula_teste_"), "teste.db"))
os.environ.setdefault("CALCULA_CHAVE", "chave-de-teste")
os.environ.setdefault("CALCULA_CHAVE_FATIAMENTO", "chave-de-fatiamento")
sys.path.insert(0, str(RAIZ / "servidor" / "api"))

import uvicorn                                    # noqa: E402
from fastapi.staticfiles import StaticFiles       # noqa: E402

from main import app                              # noqa: E402

app.mount("/", StaticFiles(directory=RAIZ, html=True))

if __name__ == "__main__":
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8123
    print("banco descartavel:", os.environ["CALCULA_BANCO"], flush=True)
    uvicorn.run(app, host="127.0.0.1", port=porta, log_level="warning")
