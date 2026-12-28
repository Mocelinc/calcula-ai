"""
Manda para o Calcula.AI o tempo e as gramas das pecas da pasta Projetos 3D.

  python enviar.py              uma passada: acha o que mudou, fatia e envia
  python enviar.py --simular    so mostra o que faria (nao fatia, nao envia, nao grava, nao abre nada)
  python enviar.py --todos      sem limite de fatiamentos, e abre a lista no fim (primeira carga)
  python enviar.py --arquivo X  calcula um 3MF solto, de qualquer pasta (o icone "Calcular")
  ... --config <arquivo>        usa outro arquivo de configuracao

Cada passada termina sozinha. Quem repete e o Agendador do Windows; o vigia.py
tambem pode chamar. Duas ao mesmo tempo nao ha problema: a segunda sai.

Nada vira produto por aqui. O servidor guarda como calculo, e, se for
novidade, o navegador abre no app para o dono responder se quer cadastrar.

Olha so "<produto>\\FINAL - *.3mf" e NUNCA grava nada em Projetos 3D. Se o
cache do fatiar.py for deste mesmo arquivo, usa o cache. Se nao for, roda o
fatiar.py numa COPIA temporaria, porque ele pode regravar o 3MF que recebe.

Configuracao, fila e log ficam juntos, fora do codigo:
  <sua pasta de usuario>\\CalculaAI\\enviar.json, estado.json e enviar.log
"""
import argparse
import contextlib
import copy
import datetime
import hashlib
import html
import http.client
import importlib.util
import json
import math
import msvcrt
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import webbrowser

FORMATO = 1
ROTA = "/api/integracoes/fatiamento"
AVULSO = "avulso:"      # o mesmo da API. ":" nao pode existir em nome de pasta, entao nao confunde
CONFIG = pathlib.Path.home() / "CalculaAI" / "enviar.json"
MODELO = {
    "servidor": "http://ENDERECO-DO-SERVIDOR:8081",
    "chave": "",                # a chave so de fatiamento, nao a dos aparelhos
    "pasta": "",                # a pasta Projetos 3D
    "fatiar": "",               # vazio = o fatiar.py de dentro da pasta
    "espera_segundos": 60,      # arquivo mexido ha menos que isso ainda pode estar sendo gravado
    "fatiar_por_vez": 3,        # maximo de fatiamentos por passada, para nao pesar no PC
    "abrir_navegador": True,
    "app": "",                  # vazio = igual ao servidor. Tem que ser o endereco que voce usa no
                                # navegador: a chave e os dados ficam guardados por endereco
    "abrir_ate_minutos": 30,    # arquivo mais velho que isso nao abre aba, so entra na lista
}
AVISOS_IGNORAR = {"not_support_traditional_timelapse"}    # caches antigos ainda trazem
CODIGO = re.compile(r"[A-Za-z0-9_-]{1,64}")               # o mesmo da API
ESPERA_FALHA = (600, 3600, 86400)   # nova tentativa em 10 min, 1 h e 1 dia; depois, so se o arquivo mudar
FALHAS_PARA_AVISAR = 3              # antes disso, falha do programa pode ser passageira
# O fatiar.py ja desiste do Bambu em 15 min. Aqui e maior para ele desistir
# primeiro: se o corte fosse deste lado, o Bambu ficaria rodando sozinho.
LIMITE_FATIAR = 20 * 60
LIMITE_REDE = 20
SEM_JANELA = subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS


class ConfigErrada(Exception):
    """Falta alguma coisa no enviar.json."""


class FalhaAoFatiar(Exception):
    """O fatiar.py nao deixou resultado nenhum."""


class ServidorFora(Exception):
    """Nao adianta tentar os outros agora: para e deixa tudo na fila."""


class Recusado(Exception):
    """O servidor nao aceita este envio. Repetir igual daria no mesmo."""


# ------------------------------------------------- Do cache para o envio

def numero(v):
    n = float(v)
    if not math.isfinite(n) or n < 0:
        raise ValueError(f"numero invalido: {v}")
    return n


def cor(v):
    achou = re.match(r"#[0-9A-Fa-f]{6}", str(v or ""))    # corta a transparencia de #RRGGBBAA
    return achou.group(0).upper() if achou else None


def em_portugues(erro):
    """O aviso aparece no app, entao diz o que fazer."""
    if "Invalid parameter value" in erro:
        return ("o Bambu nao aceita uma configuracao deste arquivo (costuma ser preenchimento de 100% com padrao "
                "de grade). Abra no Bambu Studio, fatie e salve de novo")
    if "Failed slicing the model" in erro:
        return "o Bambu nao conseguiu fatiar este arquivo. Abra no Bambu Studio, fatie todas as mesas e veja o aviso dele"
    return erro


def traduzir(resultado):
    """
    Do formato do fatiar.py para o da API. Se algo nao fecha, vai como erro e
    sem mesas: numero pela metade viraria preco errado.
    """
    erros = [em_portugues(str(e))[:300] for e in resultado.get("erros") or []]
    avisos = [str(a) for a in resultado.get("avisos") or []]
    avisos += [f"nao aplicou {x}" for x in resultado.get("nao_aplicado") or []]
    mesas, bico = [], None
    for m in resultado.get("mesas") or []:
        nome = str(m.get("mesa", "?"))
        try:
            segundos, gramas = numero(m.get("segundos") or 0), numero(m.get("gramas") or 0)
            filamentos = []
            for f in m.get("filamentos") or []:
                usado = round(numero(f.get("used_g") or 0), 2)
                if usado:
                    filamentos.append({"posicao": int(f.get("id") or 0), "material": f.get("type") or None,
                                       "cor": cor(f.get("color")), "gramas": usado})
                if bico is None and f.get("nozzle_diameter"):
                    bico = numero(f["nozzle_diameter"])
            pecas = [html.unescape(str(p)) for p in m.get("pecas") or []]
            if not segundos and not gramas and not pecas:
                continue                                   # mesa vazia no projeto
            if not segundos or not gramas or not filamentos:
                raise ValueError("sem tempo, gramas ou filamento")
            mesas.append({"mesa": int(nome), "segundos": round(segundos), "gramas": round(gramas, 2),
                          "pecas": pecas, "filamentos": filamentos})
        except (TypeError, ValueError) as e:
            erros.append(f"mesa {nome}: {e}"[:300])
        avisos += [f"mesa {nome}: {a}" for a in m.get("avisos") or [] if a not in AVISOS_IGNORAR]
    if not mesas and not erros:
        erros.append("o fatiamento nao trouxe nenhuma mesa")
    return {"situacao": "erro" if erros else "ok", "bico": bico, "mesas": [] if erros else mesas,
            "erros": erros, "avisos": [a[:300] for a in dict.fromkeys(avisos)][:20],
            "versao_bambu": resultado.get("versao")}


def assinatura(corpo):
    """
    Identifica o RESULTADO, nao o arquivo: salvar de novo no Bambu muda os
    bytes do 3MF sem mudar tempo nem gramas, e isso nao e novidade.
    """
    fatos = {k: corpo[k] for k in ("situacao", "bico", "mesas", "erros")}
    return hashlib.sha256(json.dumps(fatos, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def sha(arquivo):
    with open(arquivo, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def marca(arquivo):
    info = arquivo.stat()
    return [info.st_size, info.st_mtime_ns]


def data_iso(quando):
    return datetime.datetime.fromtimestamp(quando).astimezone().isoformat(timespec="seconds")


def resumo(corpo):
    if corpo["situacao"] != "ok":
        return corpo["situacao"] + (": " + corpo["erros"][0] if corpo["erros"] else "")
    s = sum(m["segundos"] for m in corpo["mesas"])
    g = sum(m["gramas"] for m in corpo["mesas"])
    cores = {(f["material"], f["cor"]) for m in corpo["mesas"] for f in m["filamentos"]}
    return f"{len(corpo['mesas'])} mesa(s), {s // 3600}h{s % 3600 // 60:02d}, {g:.2f} g, {len(cores)} cor(es)"


# -------------------------------------------------------------- fatiar.py

def carregar_fatiar(caminho):
    """
    So para usar a conta da assinatura dele, sem copiar a formula para ca. Se
    der errado, seguimos sem cache: tudo passa pela copia temporaria.
    """
    sys.dont_write_bytecode = True      # nao cria __pycache__ na pasta dele
    try:
        spec = importlib.util.spec_from_file_location("fatiar_do_dono", caminho)
        modulo = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(modulo)
        return modulo
    except (Exception, SystemExit):
        return None


def do_cache(modulo, arquivo):
    """
    O que o fatiar.py ja guardou, se for deste conteudo exato e sem erro. O
    cache e so um atalho: qualquer problema nele (gravado pela metade, por
    exemplo) apenas leva a fatiar a copia.
    """
    try:
        cache = arquivo.parent / ".fatiar_cache.json"
        item = json.loads(cache.read_text(encoding="utf-8"))[arquivo.name]
        geral, pecas = modulo.config_do_arquivo(modulo.carregar_config(str(arquivo.parent)), arquivo.name)
        if item["assinatura_entrada"] != modulo.assinatura(str(arquivo), geral, pecas):
            return None
        corpo = traduzir(item["resultado"])
        if corpo["situacao"] != "ok":
            return None
        return dict(corpo, fatiado_em=data_iso(cache.stat().st_mtime))
    except (Exception, SystemExit):
        return None


def fatiar_copia(fatiar, arquivo):
    """
    Fatia uma copia numa pasta temporaria, sem o CONFIG.json: vale o arquivo
    como o dono salvou, que e o que ele imprime. O fatiar.py so olha FINAL.
    """
    nome = arquivo.name if arquivo.name.startswith("FINAL - ") else f"FINAL - {arquivo.name}"
    with tempfile.TemporaryDirectory(prefix="enviar_", ignore_cleanup_errors=True) as tmp:
        pasta = pathlib.Path(tmp)
        (pasta / nome).write_bytes(arquivo.read_bytes())
        try:
            r = subprocess.run([sys.executable, str(fatiar), str(pasta), "--sem-fotos"], cwd=pasta,
                               env=dict(os.environ, PYTHONIOENCODING="utf-8"), stdin=subprocess.DEVNULL,
                               capture_output=True, text=True, encoding="utf-8", errors="replace",
                               timeout=LIMITE_FATIAR, creationflags=SEM_JANELA)
        except subprocess.TimeoutExpired:
            raise FalhaAoFatiar("o fatiar.py demorou demais")
        try:
            item = json.loads((pasta / ".fatiar_cache.json").read_text(encoding="utf-8"))[nome]
            return dict(traduzir(item["resultado"]), fatiado_em=data_iso(time.time()))
        except Exception:
            linhas = (r.stderr or r.stdout).strip().splitlines()
            raise FalhaAoFatiar(linhas[-1][-300:] if linhas else f"o fatiar.py saiu com {r.returncode}")


# --------------------------------------------------------------- Servidor

class SemDesvio(urllib.request.HTTPRedirectHandler):
    """Nao segue redirecionamento: a chave iria junto para outro endereco."""
    def redirect_request(self, *args):
        return None


# ProxyHandler vazio: o servidor e da rede de casa, nunca passa por proxy.
ABRIDOR = urllib.request.build_opener(urllib.request.ProxyHandler({}), SemDesvio)


def postar(cfg, corpo):
    """Devolve a resposta da API: resultado, calculo (o codigo) e perguntar."""
    pedido = urllib.request.Request(
        cfg["servidor"].rstrip("/") + ROTA, data=json.dumps(corpo, ensure_ascii=False).encode(), method="POST",
        headers={"Content-Type": "application/json", "X-Chave": cfg["chave"]})
    try:
        with ABRIDOR.open(pedido, timeout=LIMITE_REDE) as r:
            resposta = json.loads(r.read(65536))
        if resposta["resultado"] not in ("criado", "atualizado", "sem_mudanca"):
            raise ValueError("resultado desconhecido")
        return resposta
    except urllib.error.HTTPError as e:
        with e:
            try:
                detalhe = str(json.loads(e.read(65536))["detail"])[:300]
            except Exception:
                detalhe = f"codigo {e.code}"
        if e.code in (400, 413, 422):
            raise Recusado(detalhe)
        if e.code in (401, 403):
            raise ServidorFora("a chave de fatiamento nao foi aceita: confira o enviar.json")
        if e.code in (404, 405):
            raise ServidorFora("a API do servidor ainda nao tem a entrada de fatiamento")
        raise ServidorFora(f"o servidor respondeu com erro: {detalhe}")
    except (OSError, http.client.HTTPException) as e:
        raise ServidorFora(f"servidor fora do ar: {getattr(e, 'reason', None) or e!r}")
    except (ValueError, KeyError, TypeError):
        raise ServidorFora("quem respondeu nao foi a API do Calcula.AI")


def abrir_pergunta(cfg, codigos, avisar, abrir):
    destino = f"calculo={next(iter(codigos))}" if len(codigos) == 1 else "calculos"
    endereco = f"{(cfg['app'] or cfg['servidor']).rstrip('/')}/#{destino}"
    try:
        abriu = abrir(endereco)
    except Exception as e:
        abriu = False
        avisar(f"erro ao abrir o navegador: {e!r}")
    if not abriu:
        avisar(f"o navegador nao abriu. A pergunta esta em {endereco}")


# ---------------------------------------------------------- Arquivo solto

def calcular_soltos(cfg, arquivos, avisar=print, abrir=webbrowser.open):
    """
    Os 3MF jogados no icone "Calcular". Nao passam pela fila: quem jogou esta
    olhando a janela, entao o que der errado aparece ali na hora.
    """
    fatiar = pathlib.Path(cfg["fatiar"] or pathlib.Path(cfg["pasta"]) / "fatiar.py")
    codigos, tudo_certo = set(), True
    for arquivo in map(pathlib.Path, arquivos):
        try:
            if arquivo.suffix.lower() != ".3mf" or not arquivo.is_file():
                raise FalhaAoFatiar("so calculo arquivo 3MF, salvo pelo Bambu Studio")
            avisar(f"calculando {arquivo.name}... pode levar alguns minutos")
            corpo = fatiar_copia(fatiar, arquivo)
            if corpo["situacao"] != "ok":
                raise FalhaAoFatiar(corpo["erros"][0])
            produto = AVULSO + re.sub(r"^FINAL - ", "", arquivo.stem)
            corpo.update(formato=FORMATO, produto=produto, arquivo=arquivo.name, anterior=None)
            corpo["assinatura"] = assinatura(corpo)
            resposta = postar(cfg, corpo)
            avisar(f"pronto: {arquivo.name}: {resumo(corpo)}")
            if isinstance(resposta.get("calculo"), str) and CODIGO.fullmatch(resposta["calculo"]):
                codigos.add(resposta["calculo"])
        except (FalhaAoFatiar, Recusado, ServidorFora, OSError) as e:
            tudo_certo = False
            avisar(f"NAO DEU: {arquivo.name}: {e}")
    if codigos:
        abrir_pergunta(cfg, codigos, avisar, abrir)
    return tudo_certo


# ---------------------------------------------------------------- Passada

class Passada:
    """
    Uma volta completa. `estado["arquivos"]` guarda, por "produto/arquivo":
      marca, sha      como o arquivo estava quando foi lido
      salvo_em        quando o dono salvou ou copiou o arquivo para la
      corpo           o ultimo resultado, pronto para enviar
      pendente        True = esta na fila
      enviada         assinatura do que o servidor ja confirmou
      falhas, refazer_em, sumiu_em, recusa
    A fila tem no maximo um item por arquivo: o novo substitui o velho, entao
    nada chega fora de ordem.
    """

    def __init__(self, cfg, estado, simular=False, todos=False, avisar=print, salvar=lambda: None,
                 agora=time.time, abrir=webbrowser.open):
        self.cfg, self.simular, self.todos = cfg, simular, todos
        self.estado = copy.deepcopy(estado) if simular else estado
        self.arquivos = self.estado.setdefault("arquivos", {})
        self.avisar, self.agora, self.abrir = avisar, agora, abrir
        self.salvar = (lambda: None) if simular else salvar
        self.raiz = pathlib.Path(cfg["pasta"])
        self.fatiar = pathlib.Path(cfg["fatiar"] or self.raiz / "fatiar.py")
        self.modulo = carregar_fatiar(self.fatiar)
        self.vagas = float("inf") if todos else cfg["fatiar_por_vez"]
        self.faltou = 0
        self.incompletas = set()            # pastas com arquivo por fatiar: esperam para ir tudo junto
        self.perguntas = set()              # calculos que merecem abrir o navegador

    def rodar(self):
        if not self.raiz.is_dir():
            raise ConfigErrada(f"nao achei a pasta {self.raiz}")
        if self.todos:
            for item in self.arquivos.values():
                item["recusa"] = None
                if item["falhas"]:
                    item["falhas"], item["refazer_em"] = 0, 0
        for arquivo in sorted(self.raiz.glob("*/FINAL - *.3mf")):
            if arquivo.parent.name[0] in "._" or not arquivo.is_file():
                continue
            try:
                self.conferir(arquivo)
            except OSError as e:            # em uso, apagado no meio: fica para a proxima
                self.avisar(f"{arquivo.parent.name}/{arquivo.name}: nao deu para ler agora ({e.strerror or e})")
            self.salvar()
        self.conferir_sumidos()
        self.salvar()
        if self.faltou:
            self.avisar(f"{self.faltou} arquivo(s) por fatiar" + ("" if self.simular else ", na proxima passada"))
        try:
            self.enviar()
        finally:
            self.abrir_app()                # o que ja chegou la merece a pergunta, mesmo se o resto falhou

    # ------------------------------------------------ o que mudou na pasta

    def conferir(self, arquivo):
        produto, agora = arquivo.parent.name, self.agora()
        chave = f"{produto}/{arquivo.name}"
        antes = marca(arquivo)
        item = self.arquivos.get(chave)
        if item:
            item["sumiu_em"] = None
            em_dia = item["refazer_em"] is None or agora < item["refazer_em"]
            if item["marca"] == antes and em_dia:
                return
        info = arquivo.stat()
        if 0 <= agora - info.st_mtime < self.cfg["espera_segundos"]:
            self.incompletas.add(produto)
            return                          # pode estar sendo gravado
        conteudo = sha(arquivo)
        if item and item["sha"] == conteudo and item["refazer_em"] is None:
            item["marca"] = antes           # so a data mudou
            return
        if not item and self.veio_de_outro_nome(chave, antes, conteudo):
            return

        passageiro = False
        corpo = do_cache(self.modulo, arquivo)
        if corpo is None:
            if self.simular or self.vagas <= 0:
                self.faltou += 1
                self.incompletas.add(produto)
                if self.simular:
                    self.avisar(f"fatiaria: {chave}")
                return
            self.vagas -= 1
            if self.todos:                  # demora, e tem alguem olhando a janela
                self.avisar(f"calculando: {chave}")
            try:
                corpo = fatiar_copia(self.fatiar, arquivo)
            except FalhaAoFatiar as e:
                passageiro = True
                corpo = {"situacao": "erro", "bico": None, "mesas": [], "erros": [str(e)], "avisos": [],
                         "versao_bambu": None, "fatiado_em": data_iso(time.time())}
        if marca(arquivo) != antes:
            return                          # mudou enquanto era lido: a proxima passada pega

        item = self.arquivos.setdefault(chave, {"corpo": None, "enviada": None, "pendente": False, "falhas": 0})
        if item.get("sha") != conteudo:
            item["falhas"] = 0
        # Copiar no Windows mantem a data de alteracao; a de criacao e que muda.
        item.update(marca=antes, sha=conteudo, sumiu_em=None, refazer_em=None,
                    salvo_em=max(info.st_mtime, info.st_birthtime))
        if corpo["situacao"] == "erro":
            item["falhas"] += 1
            if item["falhas"] <= len(ESPERA_FALHA):
                item["refazer_em"] = agora + ESPERA_FALHA[item["falhas"] - 1]
            self.avisar(f"nao fatiou: {chave}: {corpo['erros'][0]}")
            if passageiro and item["falhas"] < FALHAS_PARA_AVISAR:
                return
        else:
            item["falhas"] = 0
        self.na_fila(chave, item, corpo)

    def na_fila(self, chave, item, corpo):
        """Troca o resultado do arquivo e decide se ele precisa ser enviado."""
        produto, nome = chave.split("/", 1)
        anterior = (item["corpo"] or {}).get("anterior")      # troca de nome que o servidor ainda nao sabe
        corpo = dict(corpo, formato=FORMATO, produto=produto, arquivo=nome, anterior=anterior)
        corpo["assinatura"] = assinatura(corpo)
        if anterior:                        # igual: mudou so o nome, nao a peca
            corpo["anterior"] = dict(anterior, igual=corpo["assinatura"] == item["enviada"])
        item.update(corpo=corpo, recusa=None,
                    pendente=bool(anterior) or corpo["assinatura"] != item["enviada"])

    def veio_de_outro_nome(self, chave, antes, conteudo):
        """Mesmo conteudo de um arquivo que nao existe mais: foi renomeado, ele ou a pasta."""
        for velha, item in self.arquivos.items():
            if item["sha"] == conteudo and item["corpo"] and not (self.raiz / velha).exists():
                break
        else:
            return False
        del self.arquivos[velha]
        self.arquivos[chave] = item
        item.update(marca=antes, sumiu_em=None)
        if item["enviada"] and not item["corpo"].get("anterior"):
            de_produto, de_nome = velha.split("/", 1)
            item["corpo"]["anterior"] = {"produto": de_produto, "arquivo": de_nome,
                                         "pasta_existe": (self.raiz / de_produto).is_dir()}
        self.avisar(f"mudou de nome: {velha} -> {chave}")
        self.na_fila(chave, item, item["corpo"])
        return True

    def conferir_sumidos(self):
        """
        FINAL que saiu da pasta (virou ANTIGO ou foi apagado). So vale se a
        pasta do produto continua la e o arquivo faltou em duas passadas: ao
        salvar, o Bambu pode tirar o arquivo por um instante. Pasta inteira
        sumida nao gera aviso nenhum: pode ser so um disco fora do lugar.
        """
        agora = self.agora()
        for chave, item in list(self.arquivos.items()):
            caminho = self.raiz / chave
            if caminho.exists() or not caminho.parent.is_dir():
                continue
            if item["corpo"] and item["corpo"]["situacao"] == "retirado":
                continue
            if not item.get("sumiu_em"):
                item["sumiu_em"] = agora
            elif agora - item["sumiu_em"] >= self.cfg["espera_segundos"]:
                if not item["enviada"]:
                    del self.arquivos[chave]        # o servidor nem chegou a saber dele
                    continue
                item.update(marca=None, sha=None, refazer_em=None, falhas=0)
                self.na_fila(chave, item, {"situacao": "retirado", "bico": None, "mesas": [], "erros": [],
                                           "avisos": [], "versao_bambu": None, "fatiado_em": data_iso(agora)})

    # ---------------------------------------------------- fila e navegador

    def enviar(self):
        for chave, item in list(self.arquivos.items()):
            if not item["pendente"] or item["recusa"]:
                continue
            if self.simular:
                self.avisar(f"enviaria: {chave}: {resumo(item['corpo'])}")
                continue
            if chave.split("/", 1)[0] in self.incompletas:
                continue                    # senao o app perguntaria com metade da peca
            try:
                resposta = postar(self.cfg, item["corpo"])
            except Recusado as e:
                item["recusa"] = str(e)
                self.avisar(f"o servidor recusou {chave}: {e}")
                self.salvar()
                continue
            except ServidorFora as e:
                if self.estado.get("problema") != str(e):       # avisa uma vez, nao a cada passada
                    self.avisar(f"{e}. O que falta fica na fila.")
                    self.estado["problema"] = str(e)
                self.salvar()
                return
            self.estado["problema"] = None
            self.avisar(f"{resposta['resultado']}: {chave}: {resumo(item['corpo'])}")
            self.anotar_pergunta(item, resposta)
            if item["corpo"]["situacao"] == "retirado":
                del self.arquivos[chave]            # se voltar a ser FINAL, entra como novo
            else:
                item.update(pendente=False, enviada=item["corpo"]["assinatura"])
                item["corpo"]["anterior"] = None
            self.salvar()

    def anotar_pergunta(self, item, resposta):
        """
        Quem sabe se ha o que perguntar e o servidor (ele guarda as respostas).
        Aqui so se decide se o dono ainda esta esperando: arquivo salvo ha
        pouco, ou --todos, que ele mesmo mandou rodar.
        """
        codigo = resposta.get("calculo")
        recente = self.todos or self.agora() - item["salvo_em"] <= self.cfg["abrir_ate_minutos"] * 60
        if (recente and resposta.get("perguntar") is True and resposta["resultado"] != "sem_mudanca"
                and item["corpo"]["situacao"] == "ok" and isinstance(codigo, str) and CODIGO.fullmatch(codigo)):
            self.perguntas.add(codigo)

    def abrir_app(self):
        """
        Uma aba por passada: o calculo, se for um so, ou a lista. O codigo vai
        depois do #, que o navegador nao manda para o servidor nem para o log.
        """
        if not self.perguntas or not self.cfg["abrir_navegador"]:
            return
        abrir_pergunta(self.cfg, self.perguntas, self.avisar, self.abrir)

    def resta(self):
        return sum(1 for i in self.arquivos.values() if i["pendente"] or i["falhas"])


# --------------------------------------------------- Arquivos do programa

def ler_config(caminho, simular=False):
    if not caminho.exists():
        if simular:
            raise ConfigErrada(f"falta o arquivo {caminho}")
        caminho.parent.mkdir(parents=True, exist_ok=True)
        caminho.write_text(json.dumps(MODELO, indent=2, ensure_ascii=False), encoding="utf-8")
        raise ConfigErrada(f"criei {caminho}: preencha o endereco, a chave e a pasta")
    try:
        cfg = {**MODELO, **json.loads(caminho.read_text(encoding="utf-8-sig"))}
    except (ValueError, TypeError) as e:
        raise ConfigErrada(f"{caminho} nao e um JSON valido (no Windows, escreva as barras em dobro): {e}")
    if not cfg["pasta"]:
        raise ConfigErrada("falta a pasta no enviar.json")
    if not simular:
        if not re.match(r"https?://", cfg["servidor"]) or "ENDERECO" in cfg["servidor"]:
            raise ConfigErrada("falta o endereco do servidor no enviar.json")
        if cfg["app"] and not re.match(r"https?://", cfg["app"]):
            raise ConfigErrada("o endereco do app no enviar.json precisa comecar com http")
        if not cfg["chave"] or not cfg["chave"].isascii():
            raise ConfigErrada("falta a chave de fatiamento no enviar.json")
    return cfg


def ler_estado(caminho):
    """Sem estado ou com ele estragado, comeca de novo: o servidor responde sem_mudanca."""
    try:
        estado = json.loads(caminho.read_text(encoding="utf-8"))
        if isinstance(estado, dict) and isinstance(estado.get("arquivos"), dict):
            return estado
    except (FileNotFoundError, ValueError):
        pass
    return {"arquivos": {}}


def gravar_estado(caminho, estado):
    """Grava ao lado e troca de uma vez: desligar o PC no meio nao estraga a fila."""
    novo = caminho.with_suffix(".novo")
    novo.write_text(json.dumps(estado, indent=1, ensure_ascii=False), encoding="utf-8")
    os.replace(novo, caminho)


@contextlib.contextmanager
def trava(caminho):
    """Uma passada por vez. O Windows solta a trava sozinho se o programa cair."""
    with open(caminho, "w") as f:
        try:
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            yield False
        else:
            yield True


def main(args=None):
    """Saida: 0 tudo em dia, 1 algo ficou para depois, 2 configuracao errada."""
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--simular", action="store_true")
    p.add_argument("--todos", action="store_true")
    p.add_argument("--arquivo", nargs="+", metavar="3MF")
    p.add_argument("--config", type=pathlib.Path, default=CONFIG)
    a = p.parse_args(args)
    casa = a.config.resolve().parent

    def avisar(texto):
        if sys.stdout:                      # no pythonw nao ha tela
            print(texto, flush=True)
        if a.simular or not casa.is_dir():
            return
        log = casa / "enviar.log"
        if log.exists() and log.stat().st_size > 300_000:
            os.replace(log, casa / "enviar.log.antigo")
        with open(log, "a", encoding="utf-8") as f:
            f.write(f"{datetime.datetime.now():%d/%m/%Y %H:%M:%S} {texto}\n")

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")
    try:
        cfg = ler_config(a.config, a.simular)
        if a.simular:
            Passada(cfg, ler_estado(casa / "estado.json"), simular=True, todos=a.todos, avisar=avisar).rodar()
            return 0
        if a.arquivo:
            certo = calcular_soltos(cfg, a.arquivo, avisar)
            if not certo and sys.stdin and sys.stdin.isatty():
                input("\nEnter para fechar.")      # senao a janela some antes de dar para ler
            return 0 if certo else 1
        with trava(casa / "enviar.trava") as livre:
            if not livre:
                return 0                    # ja tem um rodando
            estado = ler_estado(casa / "estado.json")
            passada = Passada(cfg, estado, todos=a.todos, avisar=avisar,
                              salvar=lambda: gravar_estado(casa / "estado.json", estado))
            passada.rodar()
            return 1 if passada.resta() or passada.faltou else 0
    except ConfigErrada as e:
        avisar(f"CONFIGURACAO: {e}")
        return 2
    except Exception as e:                  # fica no log em vez de sumir
        avisar(f"ERRO: {e!r}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
