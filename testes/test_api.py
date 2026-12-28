"""
Testes da API e da migracao, com banco temporario.

  python testes/test_api.py
"""
import concurrent.futures
import json
import os
import pathlib
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

RAIZ = pathlib.Path(__file__).resolve().parent.parent
MIGRACAO = RAIZ / "servidor" / "migracoes" / "001_versao.py"
CHAVE = "chave-de-teste"


def porta_livre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def subir(banco, chave=CHAVE):
    porta = porta_livre()
    ambiente = dict(os.environ, CALCULA_BANCO=str(banco), CALCULA_CHAVE=chave)
    p = subprocess.Popen([sys.executable, "-m", "uvicorn", "main:app", "--port", str(porta), "--log-level", "error"],
                         cwd=RAIZ / "servidor" / "api", env=ambiente,
                         stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    for _ in range(100):
        if p.poll() is not None:
            erro = p.stderr.read().decode(errors="replace")
            p.stderr.close()
            raise RuntimeError(erro)
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{porta}/api/saude", timeout=1).close()
            return p, porta
        except OSError:
            time.sleep(0.1)
    p.kill()
    raise RuntimeError("a API nao subiu")


def descer(p):
    p.terminate()
    p.wait(10)
    p.stderr.close()


class Base(unittest.TestCase):
    chave_do_servidor = CHAVE

    def setUp(self):
        self.pasta = tempfile.mkdtemp(prefix="calcula_teste_")
        self.banco = pathlib.Path(self.pasta) / "teste.db"
        self.p, self.porta = subir(self.banco, self.chave_do_servidor)

    def tearDown(self):
        descer(self.p)
        shutil.rmtree(self.pasta, ignore_errors=True)

    def pedir(self, metodo, caminho, corpo=None, chave=CHAVE, tipo="application/json"):
        if corpo is not None and not isinstance(corpo, bytes):
            corpo = json.dumps(corpo).encode()
        r = urllib.request.Request(f"http://127.0.0.1:{self.porta}/api/{caminho}", data=corpo, method=metodo)
        r.add_header("Content-Type", tipo)
        if chave is not None:
            r.add_header("X-Chave", chave)
        try:
            with urllib.request.urlopen(r, timeout=10) as resp:
                bruto, status = resp.read(), resp.status
        except urllib.error.HTTPError as e:
            bruto, status = e.read(), e.code
            e.close()
        try:
            return status, json.loads(bruto)
        except ValueError:
            return status, bruto

    def gravar(self, nome, dados, base):
        return self.pedir("PUT", f"colecao/{nome}", {"dados": dados, "base": base})


class Acesso(Base):
    def test_sem_chave_ou_chave_errada_nao_le_nem_grava(self):
        self.assertEqual(self.gravar("rolos", [{"id": "a"}], 0)[0], 200)
        for chave in (None, "", "errada", CHAVE + "x"):
            for metodo, caminho in (("GET", "estado"), ("PUT", "colecao/rolos"), ("GET", "foto/a"),
                                    ("PUT", "foto/a"), ("DELETE", "foto/a")):
                status, resposta = self.pedir(metodo, caminho, b"{}" if metodo == "PUT" else None, chave)
                self.assertEqual(status, 401, (metodo, caminho, chave))
                self.assertNotIn("dados", resposta)

    def test_saude_nao_pede_chave_e_nao_ha_documentacao_aberta(self):
        self.assertEqual(self.pedir("GET", "saude", chave=None)[0], 200)
        for caminho in ("docs", "openapi.json"):
            self.assertEqual(self.pedir("GET", caminho, chave=None)[0], 404)


class ServidorSemChave(Base):
    chave_do_servidor = ""

    def test_servidor_sem_chave_configurada_nao_abre_as_portas(self):
        for chave in ("", None, "qualquer"):
            self.assertEqual(self.pedir("GET", "estado", chave=chave)[0], 503)


class Versoes(Base):
    def test_versao_sobe_e_versao_velha_e_recusada_com_os_dados_atuais(self):
        self.assertEqual(self.gravar("registros", [{"id": "a"}], 0)[1]["versao"], 1)
        self.assertEqual(self.gravar("registros", [{"id": "a"}, {"id": "b"}], 1)[1]["versao"], 2)
        status, r = self.gravar("registros", [{"id": "a"}, {"id": "c"}], 1)
        self.assertEqual(status, 409)
        self.assertEqual((r["versao"], [x["id"] for x in r["dados"]]), (2, ["a", "b"]))
        self.assertEqual(len(self.pedir("GET", "estado")[1]["registros"]["dados"]), 2)

    def test_envio_do_app_antigo_sem_versao_e_recusado(self):
        self.gravar("rolos", [{"id": "a"}], 0)
        status, _ = self.pedir("PUT", "colecao/rolos", {"dados": [], "atualizadoEm": 9999999999999})
        self.assertEqual(status, 422)
        self.assertEqual(len(self.pedir("GET", "estado")[1]["rolos"]["dados"]), 1)

    def test_vinte_envios_ao_mesmo_tempo_so_um_entra(self):
        with concurrent.futures.ThreadPoolExecutor(20) as ex:
            status = [s for s, _ in ex.map(lambda i: self.gravar("rolos", [{"id": f"r{i}"}], 0), range(20))]
        self.assertEqual(sorted(status), [200] + [409] * 19)


class Validacao(Base):
    def test_recusa_dados_que_quebrariam_as_telas(self):
        for nome, dados in (("rolos", None), ("rolos", {}), ("rolos", "x"), ("rolos", [1]), ("rolos", [{}]),
                            ("rolos", [{"id": ""}]), ("rolos", [{"id": '"><img src=x>'}]), ("rolos", [{"id": "a\n"}]),
                            ("rolos", [{"id": "a"}, {"id": "a"}]), ("ajustes", []), ("ajustes", None)):
            self.assertEqual(self.gravar(nome, dados, 0)[0], 422, (nome, dados))
        self.assertEqual(self.gravar("inventada", [], 0)[0], 404)
        self.assertEqual(self.pedir("PUT", "colecao/rolos", b"{nao e json")[0], 400)
        self.assertEqual(self.pedir("PUT", "colecao/ajustes", b'{"base":0,"dados":{"valorKwh":NaN}}')[0], 400)
        for base in (None, "0", True, 1.5):
            self.assertEqual(self.gravar("rolos", [], base)[0], 422, base)
        self.assertEqual(self.pedir("GET", "estado")[1], {})

    def test_limite_de_tamanho(self):
        grande = json.dumps({"base": 0, "dados": {"x": "a" * (5 * 1024 * 1024)}}).encode()
        try:
            self.assertEqual(self.pedir("PUT", "colecao/ajustes", grande)[0], 413)
        except OSError:
            pass   # a API pode fechar a conexao antes de receber tudo
        self.assertEqual(self.pedir("GET", "estado")[1], {})

    def test_acentos_e_numeros_voltam_iguais(self):
        dados = [{"id": "a", "nome": "Pokébola “ção” 🧾", "preco": 10.1, "qtd": 3, "ativo": False, "obs": None}]
        self.gravar("produtos", dados, 0)
        self.assertEqual(self.pedir("GET", "estado")[1]["produtos"]["dados"], dados)


class Fotos(Base):
    def test_ciclo_da_foto(self):
        self.assertEqual(self.pedir("PUT", "foto/f1", b"imagem", tipo="image/webp")[0], 200)
        self.assertEqual(self.pedir("GET", "foto/f1"), (200, b"imagem"))
        self.assertEqual(self.pedir("PUT", "foto/f1", b"x", tipo="text/html")[0], 415)
        self.assertEqual(self.pedir("PUT", "foto/f1", b"", tipo="image/png")[0], 400)
        self.assertEqual(self.pedir("DELETE", "foto/f1")[0], 200)
        self.assertEqual(self.pedir("GET", "foto/f1")[0], 404)


class Migracao(unittest.TestCase):
    def rodar(self, sentido):
        return subprocess.run([sys.executable, str(MIGRACAO), sentido, str(self.banco)],
                              capture_output=True, text=True, check=True).stdout.strip()

    def conteudo(self):
        c = sqlite3.connect(self.banco)
        try:
            return (c.execute("select nome, dados, atualizado_em from colecoes order by nome").fetchall(),
                    [x[1] for x in c.execute("pragma table_info(colecoes)")])
        finally:
            c.close()

    def setUp(self):
        self.pasta = tempfile.mkdtemp(prefix="calcula_teste_")
        self.banco = pathlib.Path(self.pasta) / "antigo.db"
        real = os.environ.get("CALCULA_COPIA")     # opcional: uma COPIA restaurada do banco
        if real:
            shutil.copy(real, self.banco)
        else:
            c = sqlite3.connect(self.banco)
            c.execute("create table colecoes (nome text primary key, dados text not null, atualizado_em integer not null)")
            c.execute("create table fotos (id text primary key, tipo text not null, dados blob not null, atualizado_em integer not null)")
            c.execute("insert into colecoes values ('rolos', '[{\"id\": \"p1\", \"cor\": \"Água\"}]', 5)")
            c.commit()
            c.close()

    def tearDown(self):
        shutil.rmtree(self.pasta, ignore_errors=True)

    def test_ida_e_volta_nao_mudam_os_dados(self):
        dados, colunas = self.conteudo()
        self.assertNotIn("versao", colunas)
        with self.assertRaisesRegex(RuntimeError, "001_versao"):
            subir(self.banco)                      # sem migrar, a API nova se recusa a subir
        self.assertIn("ida ok", self.rodar("ida"))
        self.assertEqual(self.rodar("ida"), "nada a fazer")
        self.assertEqual(self.conteudo()[0], dados)
        p, _ = subir(self.banco)
        descer(p)
        self.assertEqual(self.conteudo()[0], dados)
        self.assertIn("volta ok", self.rodar("volta"))
        self.assertEqual(self.conteudo(), (dados, colunas))


if __name__ == "__main__":
    unittest.main(verbosity=2)
