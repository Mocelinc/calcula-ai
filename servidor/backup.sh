#!/bin/sh
# Backup diario: configuracao do Cosmos e dados do projeto. Guarda 7 dias.
# O atualizar.sh instala este arquivo em /opt/backup.sh; quem chama e o
# /etc/cron.d/backup-servidor, todo dia as 3h.
set -eu
destino=/opt/backups
preparo=$destino/preparo
registro=/var/log/backup-servidor.log
arquivo=$destino/servidor-$(date +%F).tar.gz

falhou() { echo "$(date +%F\ %T) backup FALHOU: $1" >> "$registro"; exit 1; }

# Copia do banco feita pelo proprio SQLite: copiar o arquivo no meio de uma
# gravacao poderia guardar um banco quebrado. A pasta de preparo e sempre a
# mesma, e a copia de hoje fica por cima da de ontem.
mkdir -p "$preparo/opt/calcula-ai/dados"
chmod 700 "$preparo"
python3 - /opt/calcula-ai/dados/calcula.db "$preparo/opt/calcula-ai/dados/calcula.db" <<'PY' || falhou "banco"
import sqlite3, sys
de = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
para = sqlite3.connect(sys.argv[2])
de.backup(para)
assert para.execute("pragma integrity_check").fetchone()[0] == "ok"
PY

# Codigo 1 do tar e "um arquivo mudou enquanto eu lia": o Cosmos esta no ar.
codigo=0
tar czf "$arquivo.parcial" -C / var/lib/cosmos -C "$preparo" opt/calcula-ai/dados 2>/dev/null || codigo=$?
[ "$codigo" -le 1 ] || falhou "tar saiu com $codigo"

# Le quem administra o servidor (o PC busca a copia com esse usuario).
chown root:1000 "$arquivo.parcial"
chmod 640 "$arquivo.parcial"
mv "$arquivo.parcial" "$arquivo"
find "$destino" -maxdepth 1 -name "servidor-*.tar.gz" -mtime +7 -delete

# Anota a hora para o app avisar quando o backup atrasar. O mv troca o arquivo
# inteiro, sem seguir atalho que alguem tenha deixado no lugar dele.
date +%s > "$preparo/ultimo-backup"
chmod 644 "$preparo/ultimo-backup"
mv -fT "$preparo/ultimo-backup" /opt/calcula-ai/dados/ultimo-backup \
  || echo "$(date +%F\ %T) backup feito, mas o app nao sera avisado" >> "$registro"
echo "$(date +%F\ %T) backup ok $(du -h "$arquivo" | cut -f1)" >> "$registro"
