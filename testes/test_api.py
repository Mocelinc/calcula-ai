"""
Testes da API e da migracao, com banco temporario.

  python testes/test_api.py
"""
import concurrent.futures
import hashlib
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
MIGRACOES = RAIZ / "servidor" / "migracoes"
CHAVE = "chave-de-teste"
CHAVE_FATIAMENTO = "chave-de-fatiamento"


def porta_livre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def subir(banco, chave=CHAVE):
    porta = porta_livre()
    ambiente = dict(os.environ, CALCULA_BANCO=str(banco), CALCULA_CHAVE=chave,
                    CALCULA_CHAVE_FATIAMENTO=CHAVE_FATIAMENTO if chave else "")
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


class Movimentos(Base):
    def test_acertos_do_rolo_sincronizam_como_as_outras_listas(self):
        m = [{"id": "mov-1", "roloId": "r1", "gramas": -12.5, "motivo": "balanca"}]
        self.assertEqual(self.gravar("movimentos", m, 0)[0], 200)
        self.assertEqual(self.pedir("GET", "estado")[1]["movimentos"]["dados"], m)
        self.assertEqual(self.gravar("movimentos", {}, 1)[0], 422)


class Pedidos(Base):
    def test_clientes_pedidos_e_pagamentos_sincronizam(self):
        for nome in ("clientes", "pedidos", "pagamentos"):
            itens = [{"id": f"{nome}-1", "valor": 10}]
            self.assertEqual(self.gravar(nome, itens, 0)[0], 200)
            self.assertEqual(self.pedir("GET", "estado")[1][nome]["dados"], itens)
            self.assertEqual(self.gravar(nome, itens, 0)[0], 409)

    def test_hora_do_backup(self):
        self.assertEqual(self.pedir("GET", "backup"), (200, {"ultimo": None}))
        (self.banco.parent / "ultimo-backup").write_text("1798480000\n")
        self.assertEqual(self.pedir("GET", "backup"), (200, {"ultimo": 1798480000000}))
        self.assertEqual(self.pedir("GET", "backup", chave="errada")[0], 401)


class Fotos(Base):
    def test_ciclo_da_foto(self):
        self.assertEqual(self.pedir("PUT", "foto/f1", b"imagem", tipo="image/webp")[0], 200)
        self.assertEqual(self.pedir("GET", "foto/f1"), (200, b"imagem"))
        self.assertEqual(self.pedir("PUT", "foto/f1", b"x", tipo="text/html")[0], 415)
        self.assertEqual(self.pedir("PUT", "foto/f1", b"", tipo="image/png")[0], 400)
        self.assertEqual(self.pedir("DELETE", "foto/f1")[0], 200)
        self.assertEqual(self.pedir("GET", "foto/f1")[0], 404)


class Calculos(Base):
    def mandar(self, pasta="Vaso", arquivo="FINAL - a.3mf", segundos=3600, gramas=50, material="PLA", **outros):
        corpo = {"formato": 1, "produto": pasta, "arquivo": arquivo, "situacao": "ok", "anterior": None, "bico": 0.4,
                 "mesas": [{"mesa": 1, "segundos": segundos, "gramas": gramas, "pecas": ["Vaso"],
                            "filamentos": [{"posicao": 1, "material": material, "cor": "#112233", "gramas": gramas}]}],
                 "avisos": [], "erros": [], **outros}
        if corpo["situacao"] != "ok":
            corpo["mesas"] = []
        corpo.setdefault("assinatura", json.dumps([corpo["situacao"], corpo["bico"], corpo["mesas"], corpo["erros"]])[:200])
        corpo["assinatura"] = hashlib.sha256(corpo["assinatura"].encode()).hexdigest()
        return self.pedir("POST", "integracoes/fatiamento", corpo, CHAVE_FATIAMENTO)

    def lista(self):
        return self.pedir("GET", "calculos")[1]

    def ligar(self, produto="prod_1", existe=True):
        x = self.lista()[0]
        if existe:
            versao = self.pedir("GET", "estado")[1].get("produtos", {}).get("versao", 0)
            self.gravar("produtos", [{"id": produto, "precoPadrao": 50}], versao)
        s, _ = self.pedir("PUT", f"calculos/{x['id']}", {"versao": x["versao"], "produtoId": produto, "escolha": {"unidades": 2}})
        self.assertEqual(s, 200)
        return x["id"]

    def resumo(self, r):
        return r[0], r[1].get("resultado"), r[1].get("perguntar")

    def test_cada_chave_so_abre_o_seu_lado(self):
        corpo = {"formato": 1}
        for chave in (None, "", CHAVE):
            self.assertEqual(self.pedir("POST", "integracoes/fatiamento", corpo, chave)[0], 401)
        for metodo, caminho in (("GET", "estado"), ("GET", "calculos"), ("PUT", "colecao/rolos"), ("PUT", "calculos/x"),
                                ("DELETE", "calculos/x?versao=1"), ("GET", "foto/a")):
            self.assertEqual(self.pedir(metodo, caminho, b"{}" if metodo == "PUT" else None, CHAVE_FATIAMENTO)[0], 401)

    def test_chega_pergunta_uma_vez_e_nunca_mexe_em_produto(self):
        self.gravar("produtos", [{"id": "p", "nome": "Vaso"}], 0)
        antes = self.pedir("GET", "estado")[1]
        self.assertEqual(self.resumo(self.mandar()), (200, "criado", True))
        self.assertEqual(self.resumo(self.mandar()), (200, "sem_mudanca", False))
        self.assertEqual(self.pedir("GET", "estado")[1], antes)
        x, = self.lista()
        self.assertEqual((x["nome"], x["produtoId"], x["arquivos"][0]["mesas"][0]["gramas"]), ("Vaso", None, 50))

    def test_descartado_some_e_so_volta_se_a_peca_mudar(self):
        self.mandar()
        x, = self.lista()
        self.assertEqual(self.pedir("DELETE", f"calculos/{x['id']}?versao={x['versao']}")[0], 200)
        self.assertEqual(self.lista(), [])
        c = sqlite3.connect(self.banco)
        self.assertEqual(c.execute("select count(*) from calculos").fetchone(), (0,))
        c.close()
        igual = {"produto": "Vaso", "arquivo": "FINAL - a.3mf", "pasta_existe": False, "igual": True}
        self.assertEqual(self.resumo(self.mandar("Vaso novo", anterior=igual)), (200, "sem_mudanca", False))
        self.assertEqual(self.resumo(self.mandar(segundos=3700)), (200, "criado", True))

    def test_mudanca_pequena_atualiza_calada_e_a_grande_pergunta(self):
        self.mandar()
        self.assertEqual(self.resumo(self.mandar(segundos=3900)), (200, "atualizado", False))
        self.assertEqual(self.lista()[0]["arquivos"][0]["mesas"][0]["segundos"], 3900)
        self.assertEqual(self.resumo(self.mandar(segundos=4400)), (200, "atualizado", True))
        self.assertEqual(self.resumo(self.mandar(segundos=4400, material="PETG")), (200, "atualizado", True))
        self.assertEqual(self.resumo(self.mandar(segundos=4400, material="PETG", bico=0.2)), (200, "atualizado", True))
        self.assertEqual(self.resumo(self.mandar(arquivo="FINAL - b.3mf")), (200, "atualizado", True))
        self.assertEqual(len(self.lista()), 1)

    def test_dez_mudancas_de_5_por_cento_nao_passam_caladas(self):
        self.mandar(segundos=1000)
        self.ligar()
        t, perguntas = 1000, 0
        for _ in range(10):
            t = round(t * 1.05)
            perguntas += self.mandar(segundos=t)[1]["perguntar"]
        self.assertEqual(perguntas, 3)

    def test_produto_ligado_so_volta_com_mudanca_grande_e_traz_o_antes(self):
        self.mandar()
        codigo = self.ligar()
        self.assertEqual(self.lista(), [])
        self.assertEqual(self.resumo(self.mandar(segundos=3700)), (200, "atualizado", False))
        self.assertEqual(self.lista(), [])
        self.assertEqual(self.resumo(self.mandar(segundos=9000)), (200, "atualizado", True))
        x, = self.lista()
        self.assertEqual((x["id"], x["produtoId"], x["respondido"]["totais"]["segundos"], x["respondido"]["escolha"]),
                         (codigo, "prod_1", 3600, {"unidades": 2}))

    def test_produto_excluido_no_app_volta_como_calculo_novo(self):
        self.mandar()
        self.ligar(existe=False)
        self.assertEqual(self.resumo(self.mandar(segundos=3700)), (200, "atualizado", True))
        self.assertEqual(self.lista()[0]["produtoId"], None)

    def test_resposta_dada_com_a_tela_velha_nao_vale(self):
        self.mandar()
        x, = self.lista()
        self.mandar(segundos=9000)
        self.assertEqual(self.pedir("DELETE", f"calculos/{x['id']}?versao={x['versao']}")[0], 409)
        corpo = {"versao": x["versao"], "produtoId": "p", "escolha": {}}
        self.assertEqual(self.pedir("PUT", f"calculos/{x['id']}", corpo)[0], 409)
        self.ligar()
        self.assertEqual(self.pedir("PUT", f"calculos/{x['id']}", corpo)[0], 404)
        for ruim in ({}, [], {"versao": 1, "produtoId": '"><b>', "escolha": {}}, {"versao": 1, "produtoId": "p"}):
            self.assertEqual(self.pedir("PUT", f"calculos/{x['id']}", ruim)[0], 422, ruim)

    def test_erro_guarda_os_numeros_e_retirado_tira(self):
        self.mandar()
        self.assertEqual(self.resumo(self.mandar(situacao="erro", erros=["fora da mesa"])), (200, "atualizado", False))
        a = self.lista()[0]["arquivos"][0]
        self.assertEqual((a["problema"], a["mesas"][0]["gramas"]), ("fora da mesa", 50))
        self.mandar(arquivo="FINAL - b.3mf")
        self.assertEqual(self.resumo(self.mandar(arquivo="FINAL - b.3mf", situacao="retirado")), (200, "atualizado", False))
        self.assertEqual(len(self.lista()[0]["arquivos"]), 1)
        self.mandar(situacao="retirado")
        self.assertEqual(self.lista(), [])
        self.assertEqual(self.resumo(self.mandar(situacao="retirado")), (200, "sem_mudanca", False))

    def test_pasta_e_arquivo_que_mudam_de_nome_continuam_os_mesmos(self):
        for a in "ab":
            self.mandar(arquivo=f"FINAL - {a}.3mf")
        codigo = self.ligar()
        for a in "ab":
            ant = {"produto": "Vaso", "arquivo": f"FINAL - {a}.3mf", "pasta_existe": False, "igual": True}
            self.assertEqual(self.resumo(self.mandar("Vaso azul", f"FINAL - {a}.3mf", anterior=ant)), (200, "atualizado", False))
        ant = {"produto": "Vaso azul", "arquivo": "FINAL - a.3mf", "pasta_existe": True, "igual": True}
        self.assertEqual(self.resumo(self.mandar("Vaso azul", "FINAL - z.3mf", anterior=ant)), (200, "atualizado", False))
        self.assertEqual(self.mandar("VASO AZUL", "FINAL - b.3mf", segundos=9000)[1]["calculo"], codigo)
        x, = self.lista()
        self.assertEqual((x["id"], [a["nome"] for a in x["arquivos"]]), (codigo, ["FINAL - b.3mf", "FINAL - z.3mf"]))

    def test_arquivo_que_foi_para_outra_pasta_sai_da_primeira(self):
        self.mandar(arquivo="FINAL - a.3mf"); self.mandar(arquivo="FINAL - b.3mf")
        ant = {"produto": "Vaso", "arquivo": "FINAL - b.3mf", "pasta_existe": True, "igual": True}
        self.assertEqual(self.resumo(self.mandar("Outra", "FINAL - b.3mf", anterior=ant)), (200, "criado", True))
        self.assertEqual({x["nome"]: [a["nome"] for a in x["arquivos"]] for x in self.lista()},
                         {"Vaso": ["FINAL - a.3mf"], "Outra": ["FINAL - b.3mf"]})

    def test_arquivo_solto_pergunta_sempre_e_mostra_o_nome_limpo(self):
        self.assertEqual(self.resumo(self.mandar("avulso:Dragao", "Dragao.3mf")), (200, "criado", True))
        self.assertEqual(self.lista()[0]["nome"], "Dragao")
        self.ligar()
        self.assertEqual(self.resumo(self.mandar("avulso:Dragao", "Dragao.3mf")), (200, "atualizado", True))
        self.assertEqual(self.lista()[0]["produtoId"], "prod_1")

    def test_recusa_envio_estranho(self):
        mesa = {"mesa": 1, "segundos": 10, "gramas": 1, "pecas": [], "filamentos": [{"gramas": 1}]}
        for ruim in ({"formato": 2}, {"produto": " "}, {"arquivo": 3}, {"situacao": "feito"}, {"mesas": []}, {"mesas": None},
                     {"mesas": [{**mesa, "segundos": -1}]}, {"mesas": [{**mesa, "gramas": "9"}]},
                     {"mesas": [{**mesa, "segundos": True}]}, {"mesas": [{**mesa, "filamentos": []}]}, {"mesas": [1]},
                     {"mesas": [mesa] * 201}, {"anterior": {"produto": "x"}}, {"anterior": "x"}, {"erros": None}):
            self.assertEqual(self.mandar(**ruim)[0] if "produto" not in ruim and "arquivo" not in ruim
                             else self.pedir("POST", "integracoes/fatiamento", ruim, CHAVE_FATIAMENTO)[0], 422, ruim)
        self.assertEqual(self.pedir("POST", "integracoes/fatiamento", b"[1]", CHAVE_FATIAMENTO)[0], 422)
        self.assertEqual(self.pedir("POST", "integracoes/fatiamento", b"{", CHAVE_FATIAMENTO)[0], 400)
        self.assertEqual(self.lista(), [])


class Migracao(unittest.TestCase):
    def rodar(self, sentido, qual="001_versao.py"):
        return subprocess.run([sys.executable, str(MIGRACOES / qual), sentido, str(self.banco)],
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

    def preparar_003(self):
        for qual in ("001_versao.py", "002_calculos.py"):
            self.rodar("ida", qual)

    def colecao(self, nome):
        c = sqlite3.connect(self.banco)
        try:
            linha = c.execute("select dados from colecoes where nome = ?", (nome,)).fetchone()
            return json.loads(linha[0]) if linha else []
        finally:
            c.close()

    def por(self, nome, dados):
        c = sqlite3.connect(self.banco)
        c.execute("insert into colecoes (nome, dados, atualizado_em, versao) values (?, ?, 1, 1) "
                  "on conflict(nome) do update set dados = excluded.dados", (nome, json.dumps(dados, ensure_ascii=False)))
        c.commit()
        c.close()

    def test_003_congela_o_custo_sem_mexer_no_saldo_e_volta(self):
        self.preparar_003()
        if not os.environ.get("CALCULA_COPIA"):
            self.por("rolos", [{"id": "r1", "nome": "P01 Água", "pesoInicialG": 1000, "custoTotal": 80}])
            self.por("registros", [{"id": "a", "filamentos": [{"roloId": "r1", "pesoUnitG": 10}, {"roloId": "sumiu", "pesoUnitG": 1}], "qtd": 2},
                                   {"id": "b", "roloId": "r1", "pesoUnitG": 5}])
        dados = self.conteudo()[0]
        rolos, registros = self.colecao("rolos"), self.colecao("registros")
        self.assertIn("ida ok", self.rodar("ida", "003_filamento.py"))
        self.assertEqual(self.rodar("ida", "003_filamento.py"), "nada a fazer")
        custo = {r["id"]: r["custoTotal"] / r["pesoInicialG"] for r in rolos}
        for antes, depois in zip(registros, self.colecao("registros"), strict=True):
            for f in depois.get("filamentos", []):
                self.assertEqual(f.pop("custoG", None), custo.get(f["roloId"]))
            self.assertEqual(antes, depois)
        for antes, depois in zip(rolos, self.colecao("rolos"), strict=True):
            self.assertEqual(depois.pop("codigo"), antes["nome"].split()[0])
            self.assertEqual(antes, depois)
        p, _ = subir(self.banco)
        descer(p)
        self.assertIn("volta ok", self.rodar("volta", "003_filamento.py"))
        self.assertEqual([(n, d) for n, d, _ in self.conteudo()[0]], [(n, d) for n, d, _ in dados])

    def test_003_volta_guarda_o_desfeito_e_a_ida_devolve(self):
        self.preparar_003()
        self.por("rolos", [{"id": "r1", "nome": "P01 Preto", "pesoInicialG": 1000, "custoTotal": 80}])
        self.por("registros", [{"id": "a", "filamentos": [{"roloId": "r1", "pesoUnitG": 10}], "qtd": 1},
                               {"id": "b", "filamentos": [{"roloId": "r1", "pesoUnitG": 70}], "qtd": 1, "desfeitoEm": "2026-12-28"}])
        self.por("movimentos", [{"id": "m", "roloId": "r1", "gramas": -40}])
        self.rodar("ida", "003_filamento.py")
        self.assertIn("P01 Preto: 950 g vira 990 g", self.rodar("volta", "003_filamento.py"))
        self.assertEqual([r["id"] for r in self.colecao("registros")], ["a"])
        self.assertEqual(self.rodar("volta", "003_filamento.py"), "nada a fazer")
        self.rodar("ida", "003_filamento.py")
        self.assertEqual([r["id"] for r in self.colecao("registros")], ["a", "b"])

    def test_ida_e_volta_nao_mudam_os_dados(self):
        dados, colunas = self.conteudo()
        self.assertNotIn("versao", colunas)
        with self.assertRaisesRegex(RuntimeError, "001_versao"):
            subir(self.banco)                      # sem migrar, a API nova se recusa a subir
        self.assertIn("ida ok", self.rodar("ida"))
        self.assertEqual(self.rodar("ida"), "nada a fazer")
        with self.assertRaisesRegex(RuntimeError, "002_calculos"):
            subir(self.banco)
        self.assertEqual(self.rodar("ida", "002_calculos.py"), "ida ok")
        self.assertEqual(self.rodar("ida", "002_calculos.py"), "nada a fazer")
        self.assertEqual(self.conteudo()[0], dados)
        p, _ = subir(self.banco)
        descer(p)
        self.assertEqual(self.conteudo()[0], dados)
        self.assertEqual(self.rodar("volta", "002_calculos.py"), "volta ok")
        self.assertEqual(self.rodar("volta", "002_calculos.py"), "nada a fazer")
        self.assertIn("volta ok", self.rodar("volta"))
        self.assertEqual(self.conteudo(), (dados, colunas))


if __name__ == "__main__":
    unittest.main(verbosity=2)
