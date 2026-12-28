"""
Liga o PC ao Calcula.AI: peca salva no Bambu vira calculo no app.

  python pc/instalar_enviar.py --ssh usuario@servidor --servidor http://servidor:8081 --pasta "C:\\...\\Projetos 3D"
  python pc/instalar_enviar.py --desligar

O que faz, tudo no seu usuario do Windows:
  1. copia o enviar.py para <usuario>\\CalculaAI;
  2. busca no servidor a chave de fatiamento e guarda no enviar.json, sem mostrar.
     Essa chave so entrega pecas: nao le nem muda os dados do app;
  3. manda o que ja existe na pasta (demora alguns minutos) e abre a lista no app;
  4. cria o icone "Calcular" na Area de Trabalho, para jogar qualquer 3MF em cima;
  5. agenda uma conferida por minuto, so com voce conectado.

Rodar de novo atualiza tudo. O --desligar tira o agendamento e o icone.
"""
import argparse
import json
import os
import pathlib
import shutil
import struct
import subprocess
import sys

AQUI = pathlib.Path(__file__).resolve().parent
CASA = pathlib.Path.home() / "CalculaAI"
TAREFA = "Calcula.AI - calcular pecas salvas"
ICONE = "Calcular no Calcula.AI.lnk"


def powershell(comando, **variaveis):
    """Os textos vao por variavel de ambiente: nome de pasta nunca vira comando."""
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop';" + comando],
                       env=dict(os.environ, **variaveis), capture_output=True, text=True, errors="replace")
    if r.returncode:
        raise SystemExit(f"O Windows recusou: {r.stderr.strip()[:400]}")
    return r.stdout.strip()


def buscar_chave(ssh):
    r = subprocess.run(["ssh", "-o", "ConnectTimeout=10", ssh,
                        "sudo sed -n 's/^CALCULA_CHAVE_FATIAMENTO=//p' /etc/calcula-ai.env"],
                       capture_output=True, text=True)
    chave = r.stdout.strip()
    if r.returncode or not chave or not chave.isascii() or " " in chave:
        raise SystemExit("Nao consegui a chave. O servidor esta ligado e ja foi atualizado para esta versao?")
    return chave


def fazer_icone():
    """Um .ico pode levar um PNG dentro: basta o cabecalho."""
    png = (AQUI.parent / "icons" / "icone-192.png").read_bytes()
    ico = struct.pack("<HHH", 0, 1, 1) + struct.pack("<BBBBHHII", 192, 192, 0, 0, 1, 32, len(png), 22) + png
    (CASA / "calcular.ico").write_bytes(ico)


def desligar():
    powershell("""
      Get-ScheduledTask -TaskName $env:TAREFA -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
      $a = Join-Path ([Environment]::GetFolderPath('Desktop')) $env:ICONE
      if (Test-Path -LiteralPath $a) { Remove-Item -LiteralPath $a }""", TAREFA=TAREFA, ICONE=ICONE)
    print(f"Desligado. A configuracao continua em {CASA}.")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--ssh")
    p.add_argument("--servidor")
    p.add_argument("--pasta", type=pathlib.Path)
    p.add_argument("--desligar", action="store_true")
    a = p.parse_args()
    if a.desligar:
        return desligar()
    if not (a.ssh and a.servidor and a.pasta):
        p.error("faltou --ssh, --servidor ou --pasta")
    if not (a.pasta / "fatiar.py").is_file():
        raise SystemExit(f"Nao achei o fatiar.py em {a.pasta}")

    CASA.mkdir(exist_ok=True)
    shutil.copy(AQUI / "enviar.py", CASA / "enviar.py")
    config = CASA / "enviar.json"
    antes = json.loads(config.read_text(encoding="utf-8-sig")) if config.exists() else {}
    config.write_text(json.dumps({**antes, "servidor": a.servidor.rstrip("/"), "pasta": str(a.pasta),
                                  "chave": buscar_chave(a.ssh)}, indent=2, ensure_ascii=False), encoding="utf-8")
    print("Configuracao pronta. Calculando o que ja existe na pasta, pode demorar alguns minutos...\n", flush=True)

    python = pathlib.Path(sys.executable).with_name("python.exe")
    if subprocess.run([str(python), str(CASA / "enviar.py"), "--todos"]).returncode == 2:
        raise SystemExit("Parei aqui: a configuracao nao serviu.")

    fazer_icone()
    powershell("""
      $w = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) $env:ICONE))
      $w.TargetPath = $env:PYTHON; $w.Arguments = '"' + $env:ENVIAR + '" --arquivo'
      $w.WorkingDirectory = $env:CASA; $w.IconLocation = (Join-Path $env:CASA 'calcular.ico')
      $w.Description = 'Jogue um arquivo 3MF aqui para ver o custo no Calcula.AI'; $w.Save()
      $acao = New-ScheduledTaskAction -Execute $env:PYTHONW -Argument ('"' + $env:ENVIAR + '"') -WorkingDirectory $env:CASA
      $quando = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)
      $quem = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
      $como = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
      Register-ScheduledTask -TaskName $env:TAREFA -Action $acao -Trigger $quando -Principal $quem -Settings $como -Force | Out-Null""",
               ICONE=ICONE, TAREFA=TAREFA, CASA=str(CASA), ENVIAR=str(CASA / "enviar.py"), PYTHON=str(python),
               PYTHONW=str(python.with_name("pythonw.exe")))
    print(f'\nPronto. O icone "Calcular" esta na Area de Trabalho, e a pasta e conferida a cada minuto.\nRegistro: {CASA / "enviar.log"}')


if __name__ == "__main__":
    main()
