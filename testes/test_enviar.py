"""
Testes do enviar.py: pastas temporarias, servidor HTTP falso, fatiar falso e
navegador falso. Nao abre o Bambu, nao abre navegador, nao sai deste PC.

  python testes/test_enviar.py
"""
import contextlib
import http.server
import io
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

AQUI = pathlib.Path(__file__).resolve().parent.parent / "pc"
sys.path.insert(0, str(AQUI))
sys.dont_write_bytecode = True

import enviar                                     # noqa: E402

CHAVE = "chave-de-teste"

# Imita o que importa do fatiar.py: grava o cache na pasta que recebe, regrava
# o 3MF e tem as mesmas funcoes de assinatura. O "3MF" daqui e um JSON.
FATIAR_FALSO = '''
import glob, hashlib, json, os, pathlib, sys
def carregar_config(pasta):
    p = pathlib.Path(pasta, "CONFIG.json")
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}
def config_do_arquivo(cfg, nome): return dict(cfg.get("geral", {})), {}
def assinatura(caminho, geral, pecas):
    h = hashlib.sha1(pathlib.Path(caminho).read_bytes()); h.update(json.dumps([geral, pecas], sort_keys=True).encode()); return h.hexdigest()
if __name__ == "__main__":
    pasta, cache = sys.argv[1], {}
    for a in glob.glob(os.path.join(pasta, "FINAL - *.3mf")):
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "contagem.txt"), "a", encoding="utf-8") as f:
            f.write(os.path.basename(a) + "\\n")
        r = json.loads(pathlib.Path(a).read_text(encoding="utf-8"))
        if r.get("quebrar"): sys.exit("ERRO: bambu-studio.exe nao encontrado")
        with open(a, "a") as f: f.write(" ")
        cache[os.path.basename(a)] = {"assinatura_entrada": assinatura(a, {}, {}), "resultado": r}
    pathlib.Path(pasta, ".fatiar_cache.json").write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
'''


def fil(gramas, cor="#111111", posicao="1", material="PLA", bico="0.20"):
    return {"id": posicao, "type": material, "color": cor, "used_g": f"{gramas:.2f}", "nozzle_diameter": bico}


def mesa(n=1, segundos=3600.0, filamentos=None, pecas=("Peca",), avisos=()):
    filamentos = filamentos or [fil(10)]
    return {"mesa": str(n), "segundos": segundos, "gramas": round(sum(float(f["used_g"]) for f in filamentos), 2),
            "filamentos": filamentos, "avisos": list(avisos), "pecas": list(pecas)}


def resultado(*mesas, **outros):
    return {"avisos": [], "erros": [], "versao": "02.09.02.65", "nao_aplicado": [], "imagens": [],
            "mesas": list(mesas) or [mesa()], **outros}


class ServidorFalso:
    """Responde como a API proposta. Um calculo por pasta de produto."""

    def __init__(self):
        self.recebidos, self.arquivos, self.resposta_forcada, self.sem_pergunta = [], {}, None, set()
        dono = self

        class Pedido(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                corpo = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                status, resposta = dono.atender(self.path, self.headers.get("X-Chave"), corpo)
                dados = resposta if isinstance(resposta, bytes) else json.dumps(resposta).encode()
                self.send_response(status)
                if status == 302:
                    self.send_header("Location", "/outro")
                self.send_header("Content-Length", str(len(dados)))
                self.end_headers()
                self.wfile.write(dados)

            def log_message(self, *args):
                pass

        self.http = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pedido)
        self.endereco = f"http://127.0.0.1:{self.http.server_port}"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def atender(self, rota, chave, corpo):
        if self.resposta_forcada:
            return self.resposta_forcada
        if rota != enviar.ROTA:
            return 404, {"detail": "nao existe"}
        if chave != CHAVE:
            return 401, {"detail": "chave errada"}
        self.recebidos.append(corpo)
        quem = (corpo["produto"], corpo["arquivo"])
        if corpo["anterior"]:
            self.arquivos[quem] = self.arquivos.pop((corpo["anterior"]["produto"], corpo["anterior"]["arquivo"]))
        antes = self.arquivos.get(quem)
        self.arquivos[quem] = corpo["assinatura"]
        r = "criado" if antes is None else "sem_mudanca" if antes == corpo["assinatura"] else "atualizado"
        codigo = "calc_" + corpo["produto"].replace(" ", "_").replace(":", "_")
        return 200, {"resultado": r, "calculo": codigo,
                     "perguntar": r != "sem_mudanca" and codigo not in self.sem_pergunta}

    def fechar(self):
        self.http.shutdown()
        self.http.server_close()


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="teste_enviar_", ignore_cleanup_errors=True)
        self.addCleanup(tmp.cleanup)
        self.casa = pathlib.Path(tmp.name)
        self.raiz = self.casa / "Projetos 3D"
        self.raiz.mkdir()
        (self.casa / "fatiar.py").write_text(FATIAR_FALSO, encoding="utf-8")
        self.servidor = ServidorFalso()
        self.addCleanup(self.servidor.fechar)
        self.cfg = {**enviar.MODELO, "servidor": self.servidor.endereco, "chave": CHAVE, "pasta": str(self.raiz),
                    "fatiar": str(self.casa / "fatiar.py"), "fatiar_por_vez": 50}
        self.estado, self.avisos, self.abas = {"arquivos": {}}, [], []
        self.agora = time.time() + 120      # os arquivos dos testes ja tem 2 minutos
        # Rede de seguranca: nenhum teste chega ao navegador de verdade.
        falso = mock.patch("webbrowser.open", side_effect=AssertionError("abriu o navegador de verdade"))
        falso.start()
        self.addCleanup(falso.stop)

    def salvar(self, produto, nome, r=None):
        pasta = self.raiz / produto
        pasta.mkdir(exist_ok=True)
        arquivo = pasta / nome
        arquivo.write_text(json.dumps(r or resultado()), encoding="utf-8")
        return arquivo

    def passada(self, depois=0, **opcoes):
        self.agora += depois
        p = enviar.Passada(self.cfg, self.estado, avisar=self.avisos.append, agora=lambda: self.agora,
                           abrir=lambda e: self.abas.append(e) or True, **opcoes)
        p.rodar()
        return p

    def fatiados(self):
        conta = self.casa / "contagem.txt"
        return conta.read_text(encoding="utf-8").splitlines() if conta.exists() else []

    def guardar_cache(self, arquivo, r, geral=None):
        modulo = enviar.carregar_fatiar(self.cfg["fatiar"])
        cache = arquivo.parent / ".fatiar_cache.json"
        dados = json.loads(cache.read_text(encoding="utf-8")) if cache.exists() else {}
        dados[arquivo.name] = {"assinatura_entrada": modulo.assinatura(str(arquivo), geral or {}, {}), "resultado": r}
        cache.write_text(json.dumps(dados), encoding="utf-8")

    @property
    def recebidos(self):
        return self.servidor.recebidos


class Envio(Base):
    def test_fatia_e_envia_o_que_a_api_espera(self):
        duas = resultado(mesa(1, 3812.4, [fil(3.71), fil(0.92, "#ffffff", "2")], ["Logo &amp; moto"]))
        self.salvar("Chaveiro ROCAM", "FINAL - v6.3mf", duas)
        self.passada()
        corpo = self.recebidos[0]
        self.assertEqual((corpo["formato"], corpo["produto"], corpo["arquivo"], corpo["situacao"], corpo["bico"]),
                         (1, "Chaveiro ROCAM", "FINAL - v6.3mf", "ok", 0.2))
        self.assertEqual(corpo["mesas"], [{
            "mesa": 1, "segundos": 3812, "gramas": 4.63, "pecas": ["Logo & moto"],
            "filamentos": [{"posicao": 1, "material": "PLA", "cor": "#111111", "gramas": 3.71},
                           {"posicao": 2, "material": "PLA", "cor": "#FFFFFF", "gramas": 0.92}]}])

    def test_segunda_passada_nao_fatia_nem_envia(self):
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.passada(depois=600)
        self.assertEqual((len(self.recebidos), len(self.fatiados())), (1, 1))

    def test_salvar_de_novo_sem_mudar_o_resultado_nao_envia(self):
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.salvar("A", "FINAL - a.3mf", resultado(imagens=["outros bytes"]))
        self.passada(depois=600)
        self.assertEqual((len(self.fatiados()), len(self.recebidos)), (2, 1))

    def test_mudou_o_tempo_envia_de_novo(self):
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.salvar("A", "FINAL - a.3mf", resultado(mesa(segundos=9000.0)))
        self.passada(depois=600)
        self.assertEqual([c["mesas"][0]["segundos"] for c in self.recebidos], [3600, 9000])
        self.assertEqual(len(self.servidor.arquivos), 1)

    def test_varias_mesas_e_varios_final_vao_separados(self):
        self.salvar("P", "FINAL - Mesa 1.3mf", resultado(mesa(1), mesa(2)))
        self.salvar("P", "FINAL - Mesa 2.3mf")
        self.passada()
        self.assertEqual([len(c["mesas"]) for c in self.recebidos], [2, 1])

    def test_so_olha_final(self):
        for nome in ("ANTIGO - a.3mf", "VARIANTE - a.3mf", "ORIGINAL - a.3mf", "FINAL - a.stl", "FINAL - a.3mf.tmp"):
            self.salvar("A", nome)
        self.passada()
        self.assertEqual(self.recebidos, [])

    def test_nao_muda_nada_em_projetos_3d(self):
        self.salvar("A", "FINAL - a.3mf")
        self.salvar("B", "FINAL - b.3mf", {"quebrar": True})

        def retrato():
            return {p.relative_to(self.raiz): (p.stat().st_mtime_ns, p.read_bytes() if p.is_file() else b"")
                    for p in self.raiz.rglob("*")}
        antes = retrato()
        self.passada()
        self.assertEqual(len(self.fatiados()), 2)
        self.assertEqual(retrato(), antes)

    def test_limite_por_passada(self):
        self.cfg["fatiar_por_vez"] = 2
        for n in range(5):
            self.salvar(f"Pasta {n}", "FINAL - a.3mf", resultado(mesa(segundos=100.0 + n)))
        self.passada()
        self.assertEqual(len(self.recebidos), 2)
        self.passada()
        self.passada()
        self.assertEqual(len(self.recebidos), 5)

    def test_pasta_so_vai_quando_todos_os_arquivos_dela_estao_prontos(self):
        self.cfg["fatiar_por_vez"] = 2
        for n in range(3):
            self.salvar("A", f"FINAL - {n}.3mf", resultado(mesa(segundos=100.0 + n)))
        self.passada()
        self.assertEqual((len(self.recebidos), self.abas), (0, []))
        self.passada()
        self.assertEqual((len(self.recebidos), len(self.abas)), (3, 1))

    def test_todos_nao_tem_limite_e_nao_repete_o_que_ja_foi(self):
        self.cfg["fatiar_por_vez"] = 1
        for n in range(3):
            self.salvar("A", f"FINAL - {n}.3mf")
        self.passada(todos=True)
        self.assertEqual(len(self.recebidos), 3)
        self.passada(todos=True)
        self.assertEqual((len(self.recebidos), len(self.fatiados()), len(self.servidor.arquivos)), (3, 3, 3))


class Cache(Base):
    def test_cache_em_dia_dispensa_fatiar(self):
        a = self.salvar("A", "FINAL - a.3mf")
        (a.parent / "CONFIG.json").write_text('{"geral": {"wall_loops": "4"}}', encoding="utf-8")
        self.guardar_cache(a, resultado(mesa(segundos=77.0)), {"wall_loops": "4"})
        self.passada()
        self.assertEqual((self.fatiados(), self.recebidos[0]["mesas"][0]["segundos"]), ([], 77))

    def test_cache_vencido_com_erro_ou_estragado_fatia_a_copia(self):
        velho = self.salvar("A", "FINAL - velho.3mf")
        self.guardar_cache(velho, resultado(mesa(segundos=1.0)))
        self.salvar("A", "FINAL - velho.3mf", resultado(mesa(segundos=50.0)))
        erro = self.salvar("B", "FINAL - erro.3mf")
        self.guardar_cache(erro, {"arquivo": erro.name, "avisos": [], "erros": ["Bambu nao fatiou (codigo -100)"]})
        metade = self.salvar("C", "FINAL - metade.3mf")
        (metade.parent / ".fatiar_cache.json").write_text('{"FINAL - me', encoding="utf-8")
        self.passada()
        self.assertEqual(len(self.fatiados()), 3)
        self.assertEqual([c["mesas"][0]["segundos"] for c in self.recebidos], [50, 3600, 3600])

    def test_sem_fatiar_py_vira_falha_e_nao_derruba(self):
        self.cfg["fatiar"] = str(self.casa / "nao-existe.py")
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.assertEqual(self.recebidos, [])
        self.assertIn("nao fatiou", self.avisos[0])


class CasosDificeis(Base):
    def test_erro_do_bambu_vai_como_erro_sem_numeros(self):
        self.salvar("A", "FINAL - a.3mf", {"arquivo": "x", "avisos": [], "erros": ["Bambu nao fatiou (codigo -100)"]})
        self.passada()
        self.assertEqual((self.recebidos[0]["situacao"], self.recebidos[0]["mesas"]), ("erro", []))
        self.assertEqual(self.abas, [])

    def test_recusa_do_bambu_vira_instrucao(self):
        self.salvar("A", "FINAL - a.3mf", resultado(mesas=[], erros=["codigo 1 Invalid parameter value(s) included"]))
        self.passada()
        self.salvar("B", "FINAL - b.3mf", resultado(mesas=[], erros=["codigo 2 Failed slicing the model. Please"]))
        self.passada()
        for c in self.recebidos:
            self.assertIn("Abra no Bambu Studio", c["erros"][0])

    def test_mesa_sem_numero_nao_vira_calculo_pela_metade(self):
        self.salvar("A", "FINAL - a.3mf", resultado(mesa(1), mesa(2, segundos=0.0)))
        self.salvar("B", "FINAL - b.3mf", resultado(mesa(1), dict(mesa(2), filamentos=[fil(1) | {"used_g": "nan"}])))
        self.passada()
        self.assertEqual([(c["situacao"], c["mesas"]) for c in self.recebidos], [("erro", [])] * 2)

    def test_mesa_vazia_e_campos_que_faltam(self):
        vazia = {"mesa": "2", "segundos": 0.0, "gramas": 0.0, "filamentos": [], "avisos": [], "pecas": []}
        pouca = {"mesa": "1", "segundos": 60.0, "gramas": 1.0, "filamentos": [{"used_g": "1.00"}]}
        self.salvar("A", "FINAL - a.3mf", {"mesas": [pouca, vazia]})
        self.passada()
        corpo = self.recebidos[0]
        self.assertEqual((corpo["situacao"], len(corpo["mesas"]), corpo["bico"]), ("ok", 1, None))
        self.assertEqual(corpo["mesas"][0]["filamentos"],
                         [{"posicao": 0, "material": None, "cor": None, "gramas": 1.0}])

    def test_avisos_sem_repetir_e_sem_o_do_timelapse(self):
        ruido = "not_support_traditional_timelapse"
        self.salvar("A", "FINAL - a.3mf", resultado(mesa(avisos=[ruido, ruido, "ponte longa", "ponte longa"])))
        self.passada()
        self.assertEqual(self.recebidos[0]["avisos"], ["mesa 1: ponte longa"])

    def test_falha_do_programa_tenta_de_novo_e_so_depois_avisa_o_app(self):
        self.salvar("A", "FINAL - a.3mf", {"quebrar": True})
        self.passada()
        self.passada(depois=60)                         # cedo demais para tentar
        self.assertEqual((len(self.fatiados()), self.recebidos), (1, []))
        self.passada(depois=600)
        self.passada(depois=3600)
        self.assertEqual(len(self.fatiados()), 3)
        self.assertIn("nao encontrado", self.recebidos[0]["erros"][0])
        self.passada(depois=86400)
        self.passada(depois=864000)                     # desiste ate o arquivo mudar
        self.assertEqual((len(self.fatiados()), len(self.recebidos)), (4, 1))
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.assertEqual(self.recebidos[1]["situacao"], "ok")

    def test_arquivo_sendo_gravado_espera(self):
        self.salvar("A", "FINAL - a.3mf")
        self.agora = time.time() + 5
        self.passada()
        self.assertEqual(self.fatiados(), [])
        self.passada(depois=60)
        self.assertEqual(len(self.recebidos), 1)

    def test_mudou_durante_o_fatiamento_fica_para_a_proxima(self):
        a = self.salvar("A", "FINAL - a.3mf")
        original = enviar.fatiar_copia

        def lento(*args):
            r = original(*args)
            a.write_text(json.dumps(resultado(mesa(segundos=50.0), avisos=["novo"])), encoding="utf-8")
            return r
        with mock.patch("enviar.fatiar_copia", lento):
            self.passada()
        self.assertEqual(self.recebidos, [])
        self.passada()
        self.assertEqual(self.recebidos[0]["mesas"][0]["segundos"], 50)

    def test_pasta_renomeada_avisa_o_nome_antigo_e_nao_fatia_de_novo(self):
        self.salvar("Antes", "FINAL - a.3mf")
        self.passada()
        (self.raiz / "Antes").rename(self.raiz / "Depois")
        self.passada()
        self.assertEqual(self.recebidos[1]["anterior"], {"produto": "Antes", "arquivo": "FINAL - a.3mf",
                                                         "pasta_existe": False, "igual": True})
        self.assertEqual(self.recebidos[1]["produto"], "Depois")
        self.assertEqual((len(self.fatiados()), list(self.servidor.arquivos)), (1, [("Depois", "FINAL - a.3mf")]))
        self.passada(depois=600)
        self.assertEqual(len(self.recebidos), 2)

    def test_pasta_copiada_e_outro_calculo(self):
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.salvar("B", "FINAL - a.3mf")
        self.passada()
        self.assertEqual((self.recebidos[1]["produto"], self.recebidos[1]["anterior"]), ("B", None))

    def test_virou_antigo_sai_so_na_segunda_passada(self):
        a = self.salvar("A", "FINAL - a.3mf")
        self.passada()
        a.rename(a.with_name("ANTIGO - a.3mf"))
        self.passada()
        self.assertEqual(len(self.recebidos), 1)
        self.passada(depois=60)
        self.assertEqual((self.recebidos[1]["situacao"], self.recebidos[1]["mesas"]), ("retirado", []))
        self.assertEqual(self.estado["arquivos"], {})

    def test_pasta_inteira_sumida_nao_retira_nada(self):
        a = self.salvar("A", "FINAL - a.3mf")
        self.passada()
        a.unlink()
        a.parent.rmdir()
        self.passada(depois=600)
        self.passada(depois=600)
        self.assertEqual(len(self.recebidos), 1)

    def test_pasta_principal_sumida_e_erro_de_configuracao(self):
        self.cfg["pasta"] = str(self.casa / "nada")
        with self.assertRaises(enviar.ConfigErrada):
            self.passada()


class FilaESeguranca(Base):
    def test_servidor_fora_guarda_e_reenvia_so_o_mais_novo(self):
        self.salvar("A", "FINAL - a.3mf")
        self.servidor.resposta_forcada = (502, b"<html>caiu</html>")
        self.passada()
        self.salvar("A", "FINAL - a.3mf", resultado(mesa(segundos=50.0)))
        self.passada()
        self.assertEqual(self.recebidos, [])
        self.assertEqual(sum("fila" in a for a in self.avisos), 1)      # avisou uma vez so
        self.servidor.resposta_forcada = None
        self.passada()
        self.assertEqual([c["mesas"][0]["segundos"] for c in self.recebidos], [50])
        self.assertEqual(len(self.fatiados()), 2)

    def test_ninguem_atendendo_no_endereco(self):
        self.cfg["servidor"] = "http://127.0.0.1:9"
        self.salvar("A", "FINAL - a.3mf")
        self.assertEqual(self.passada().resta(), 1)
        self.assertIn("fora do ar", self.avisos[-1])

    def test_resposta_que_nao_e_da_api_fica_na_fila(self):
        self.salvar("A", "FINAL - a.3mf")
        for resposta in ((200, b"<html>roteador</html>"), (200, b"[]"), (200, {"resultado": "talvez"}), (302, b""),
                         (401, {"detail": "x"}), (404, {"detail": "x"})):
            self.servidor.resposta_forcada = resposta
            self.assertEqual(self.passada().resta(), 1, resposta)
        self.assertEqual(self.abas, [])

    def test_recusado_nao_trava_os_outros_nem_insiste(self):
        self.salvar("A", "FINAL - a.3mf")
        self.servidor.resposta_forcada = (422, {"detail": "gramas demais"})
        self.passada()
        self.assertIn("gramas demais", self.avisos[-1])
        self.servidor.resposta_forcada = None
        self.salvar("B", "FINAL - b.3mf")
        self.passada()
        self.assertEqual([c["produto"] for c in self.recebidos], ["B"])
        self.salvar("A", "FINAL - a.3mf", resultado(mesa(segundos=50.0)))
        self.passada()
        self.assertEqual(self.recebidos[-1]["produto"], "A")

    def test_simular_nao_faz_nada(self):
        a = self.salvar("A", "FINAL - a.3mf")
        self.guardar_cache(a, resultado())
        self.salvar("B", "FINAL - b.3mf")
        self.passada(simular=True)
        self.assertEqual((self.recebidos, self.fatiados(), self.abas, self.estado), ([], [], [], {"arquivos": {}}))
        self.assertTrue(any(x.startswith("enviaria: A/") for x in self.avisos))
        self.assertTrue(any(x.startswith("fatiaria: B/") for x in self.avisos))


class Navegador(Base):
    def app(self, resto):
        return f"{self.servidor.endereco}/#{resto}"

    def test_uma_peca_abre_o_calculo_dela(self):
        self.salvar("Chaveiro novo", "FINAL - a.3mf")
        self.passada()
        self.assertEqual(self.abas, [self.app("calculo=calc_Chaveiro_novo")])

    def test_endereco_nao_leva_chave_e_pode_ser_outro(self):
        self.cfg["app"] = "http://app.test:8081/"
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.assertEqual(self.abas, ["http://app.test:8081/#calculo=calc_A"])
        self.assertNotIn(CHAVE, self.abas[0])

    def test_varios_arquivos_da_mesma_pasta_abrem_um_calculo(self):
        for n in range(5):
            self.salvar("Pluviometro", f"FINAL - Mesa {n}.3mf")
        self.passada()
        self.assertEqual(self.abas, [self.app("calculo=calc_Pluviometro")])

    def test_varias_pecas_abrem_uma_aba_so_na_lista(self):
        for p in "ABCD":
            self.salvar(p, "FINAL - a.3mf")
        self.passada(todos=True)
        self.assertEqual(self.abas, [self.app("calculos")])

    def test_sem_novidade_nao_abre(self):
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.passada(depois=60)
        self.passada(todos=True)                        # tudo reenviado, tudo igual
        self.assertEqual(len(self.abas), 1)

    def test_servidor_diz_que_ja_foi_respondido(self):
        self.servidor.sem_pergunta.add("calc_A")
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.assertEqual((len(self.recebidos), self.abas), (1, []))

    def test_mudou_e_o_servidor_quer_perguntar_abre_de_novo(self):
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.salvar("A", "FINAL - a.3mf", resultado(mesa(segundos=9000.0)))
        self.passada()
        self.assertEqual(len(self.abas), 2)

    def test_saiu_da_fila_horas_depois_nao_abre(self):
        self.salvar("A", "FINAL - a.3mf")
        self.servidor.resposta_forcada = (502, b"")
        self.passada()
        self.servidor.resposta_forcada = None
        self.passada(depois=3 * 3600)
        self.assertEqual((len(self.recebidos), self.abas), (1, []))

    def test_servidor_voltou_logo_ainda_abre(self):
        self.salvar("A", "FINAL - a.3mf")
        self.servidor.resposta_forcada = (502, b"")
        self.passada()
        self.servidor.resposta_forcada = None
        self.passada(depois=300)
        self.assertEqual(len(self.abas), 1)

    def test_arquivo_antigo_nao_abre_sozinho_mas_abre_no_todos(self):
        self.salvar("A", "FINAL - a.3mf")
        self.passada(depois=86400)
        self.assertEqual((len(self.recebidos), self.abas), (1, []))
        self.salvar("B", "FINAL - b.3mf")
        self.agora += 86400
        self.passada(todos=True)
        self.assertEqual(self.abas, [self.app("calculo=calc_B")])

    def test_copiar_um_arquivo_velho_para_a_pasta_conta_como_novo(self):
        a = self.salvar("A", "FINAL - a.3mf")
        semana_passada = time.time() - 7 * 86400
        os.utime(a, (semana_passada, semana_passada))   # como a copia do Windows: a criacao e de agora
        self.passada()
        self.assertEqual(len(self.abas), 1)

    def test_desligado_na_configuracao(self):
        self.cfg["abrir_navegador"] = False
        self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.assertEqual((len(self.recebidos), self.abas), (1, []))

    def test_retirado_e_troca_de_nome_nao_abrem(self):
        a = self.salvar("A", "FINAL - a.3mf")
        self.passada()
        self.servidor.sem_pergunta.add("calc_B")
        a.parent.rename(self.raiz / "B")
        self.passada()
        (self.raiz / "B" / "FINAL - a.3mf").unlink()
        self.passada()
        self.passada(depois=60)
        self.assertEqual((len(self.recebidos), len(self.abas)), (3, 1))

    def test_codigo_estranho_nao_vai_para_o_navegador(self):
        for codigo in ("x&calc.exe", "../../fora", "", None, 7, "a" * 65):
            self.salvar("A", "FINAL - a.3mf", resultado(mesa(segundos=100.0 + len(self.fatiados()))))
            self.servidor.resposta_forcada = (200, {"resultado": "criado", "calculo": codigo, "perguntar": True})
            self.assertEqual(self.passada().resta(), 0)
        self.assertEqual(self.abas, [])

    def test_navegador_com_defeito_nao_perde_o_envio(self):
        def quebrado(_):
            raise OSError("sem navegador")
        for abrir in (quebrado, lambda _: False):
            self.salvar("A", "FINAL - a.3mf", resultado(mesa(segundos=100.0 + len(self.fatiados()))))
            p = enviar.Passada(self.cfg, self.estado, avisar=self.avisos.append, agora=lambda: self.agora, abrir=abrir)
            p.rodar()
            self.assertEqual(p.resta(), 0)
            self.assertIn("#calculo=calc_A", self.avisos[-1])

    def test_um_chegou_e_o_servidor_caiu_no_meio(self):
        for p in "AB":
            self.salvar(p, "FINAL - a.3mf")
        original, vezes = enviar.postar, []

        def cai_depois_do_primeiro(cfg, corpo):
            vezes.append(1)
            if len(vezes) > 1:
                raise enviar.ServidorFora("caiu")
            return original(cfg, corpo)
        with mock.patch("enviar.postar", cai_depois_do_primeiro):
            self.assertEqual(self.passada().resta(), 1)
        self.assertEqual(self.abas, [self.app("calculo=calc_A")])


class Solto(Base):
    """O icone "Calcular": um 3MF de qualquer pasta."""

    def calcular(self, *arquivos):
        return enviar.calcular_soltos(self.cfg, arquivos, self.avisos.append, lambda u: self.abas.append(u) or True)

    def test_calcula_abre_e_nao_mexe_no_arquivo(self):
        arquivo = self.casa / "Vaso baixado.3mf"
        arquivo.write_text(json.dumps(resultado()), encoding="utf-8")
        antes = arquivo.read_bytes()
        self.assertTrue(self.calcular(arquivo))
        self.assertEqual((self.recebidos[0]["produto"], self.recebidos[0]["arquivo"]),
                         ("avulso:Vaso baixado", "Vaso baixado.3mf"))
        self.assertEqual(len(self.abas), 1)
        self.assertTrue(self.calcular(arquivo))         # de novo, mesmo sem mudar: ele quer ver
        self.assertEqual(len(self.abas), 2)
        self.assertEqual((arquivo.read_bytes(), sorted(p.name for p in self.casa.glob("*.3mf"))),
                         (antes, ["Vaso baixado.3mf"]))

    def test_o_que_nao_da_e_dito_na_tela_e_nao_vai(self):
        stl = self.casa / "peca.stl"
        stl.write_text("x")
        ruim = self.casa / "ruim.3mf"
        ruim.write_text(json.dumps(resultado(erros=["peca fora da mesa"])), encoding="utf-8")
        self.assertFalse(self.calcular(stl, ruim, self.casa / "sumiu.3mf"))
        self.assertEqual((self.recebidos, self.abas, sum("NAO DEU" in a for a in self.avisos)), ([], [], 3))
        self.assertTrue(any("peca fora da mesa" in a for a in self.avisos))


class Programa(Base):
    """Pelo main(), com os arquivos de configuracao, estado, log e trava."""

    def setUp(self):
        super().setUp()
        self.config = self.casa / "CalculaAI" / "enviar.json"
        self.config.parent.mkdir()
        # Aqui o relogio e o de verdade: sem espera, e a aba fica desligada.
        self.config.write_text(json.dumps({**self.cfg, "espera_segundos": 0, "abrir_navegador": False}),
                               encoding="utf-8")

    def rodar(self, *args):
        with contextlib.redirect_stdout(io.StringIO()) as tela:
            codigo = enviar.main(["--config", str(self.config), *args])
        return codigo, tela.getvalue()

    def test_do_comeco_ao_fim(self):
        self.salvar("Pluviômetro", "FINAL - a.3mf")
        codigo, tela = self.rodar()
        self.assertEqual(codigo, 0, tela)
        self.assertEqual(self.rodar(), (0, ""))
        self.assertEqual(len(self.recebidos), 1)
        log = (self.config.parent / "enviar.log").read_text(encoding="utf-8")
        self.assertIn("criado: Pluviômetro/FINAL - a.3mf", log)
        self.assertNotIn(CHAVE, log + (self.config.parent / "estado.json").read_text(encoding="utf-8"))

    def test_simular_nao_grava_arquivo_nenhum(self):
        self.salvar("A", "FINAL - a.3mf")
        self.assertEqual(self.rodar("--simular")[0], 0)
        self.assertEqual([p.name for p in self.config.parent.iterdir()], ["enviar.json"])

    def test_estado_estragado_reenvia_sem_duplicar(self):
        self.salvar("A", "FINAL - a.3mf")
        self.rodar()
        (self.config.parent / "estado.json").write_text('{"arqui', encoding="utf-8")
        codigo, tela = self.rodar()
        self.assertEqual((codigo, len(self.servidor.arquivos)), (0, 1))
        self.assertIn("sem_mudanca", tela)

    def test_configuracao_que_falta(self):
        self.config.unlink()
        self.assertEqual(self.rodar()[0], 2)
        modelo = json.loads(self.config.read_text(encoding="utf-8"))
        self.assertEqual((modelo["chave"], modelo["pasta"]), ("", ""))
        for ruim in ("{", "[1]", json.dumps({**self.cfg, "chave": ""}), json.dumps({**self.cfg, "servidor": "file:///x"}),
                     json.dumps({**self.cfg, "app": "calc.exe"}), json.dumps({**self.cfg, "pasta": ""})):
            self.config.write_text(ruim, encoding="utf-8")
            self.assertEqual(self.rodar()[0], 2, ruim)

    def test_dois_ao_mesmo_tempo_o_segundo_sai(self):
        self.salvar("A", "FINAL - a.3mf")
        with enviar.trava(self.config.parent / "enviar.trava") as livre:
            self.assertTrue(livre)
            r = subprocess.run([sys.executable, str(AQUI / "enviar.py"), "--config", str(self.config)],
                               capture_output=True, text=True, timeout=60)
        self.assertEqual((r.returncode, r.stderr, self.recebidos), (0, "", []))

    def test_erro_inesperado_nao_estoura(self):
        with mock.patch("enviar.Passada.rodar", side_effect=RuntimeError("surpresa")):
            codigo, tela = self.rodar()
        self.assertEqual(codigo, 1)
        self.assertIn("surpresa", tela)


if __name__ == "__main__":
    unittest.main()
