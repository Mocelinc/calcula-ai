#!/bin/sh
# Atualiza o Calcula.AI no servidor a partir do GitHub.
#
#   sudo sh /opt/calcula-ai/site/servidor/atualizar.sh
#
# Na primeira vez este arquivo ainda nao esta no servidor: veja LEIAME.md.
#
# Guarda uma copia do banco, baixa o codigo, roda as migracoes e reinicia a
# API e o site. Se a versao nova nao responder, volta para a anterior sozinho.
# Pode rodar quantas vezes quiser.
set -eu

BASE=/opt/calcula-ai
SITE=$BASE/site
BANCO=$BASE/dados/calcula.db
CONFIG=/etc/calcula-ai.env
UNIDADE=/etc/systemd/system/calcula-api.service
COPIAS=/opt/backups

responde() {
    # Pela porta do site: prova o caminho inteiro, Caddy e API.
    for _ in $(seq 1 30); do
        curl -fsS -o /dev/null --max-time 3 http://127.0.0.1:8081/api/saude && return 0
        sleep 1
    done
    return 1
}

voltar() {
    echo "A versao nova nao respondeu. Voltando para $antes..." >&2
    journalctl -u calcula-api -n 15 --no-pager >&2 || true
    git -C "$SITE" reset -q --hard "$antes"
    cp "$unidade_antiga" "$UNIDADE"
    systemctl daemon-reload
    systemctl restart calcula-api
    docker restart calcula-ai >/dev/null
    if responde; then echo "A versao anterior esta no ar." >&2
    else echo "A versao anterior tambem nao respondeu. Copia do banco: $copia" >&2; fi
    exit 1
}

# Tudo dentro de uma funcao: o git pull pode trocar este arquivo no meio.
atualizar() {
    [ "$(id -u)" = 0 ] || { echo "Rode com sudo." >&2; exit 1; }
    mkdir -p "$COPIAS"

    copia=$COPIAS/calcula-antes-de-atualizar-$(date +%F-%H%M%S).db
    python3 - "$BANCO" "$copia" <<'PY'
import sqlite3, sys
de = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
para = sqlite3.connect(sys.argv[2])
de.backup(para)
assert para.execute("pragma integrity_check").fetchone()[0] == "ok"
PY
    chmod 600 "$copia"
    unidade_antiga=$COPIAS/calcula-api.service.anterior
    cp "$UNIDADE" "$unidade_antiga"
    antes=$(git -C "$SITE" rev-parse HEAD)

    git -C "$SITE" pull -q --ff-only

    # A API nao precisa ser administradora do servidor.
    id calcula >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin calcula
    if [ ! -f "$CONFIG" ]; then
        # Sem letras e numeros que se confundem: a chave e digitada no celular.
        chave=$(python3 -c 'import secrets; a="abcdefghjkmnpqrstuvwxyz23456789"; print("-".join("".join(secrets.choice(a) for _ in range(4)) for _ in range(4)))')
        (umask 077; printf 'CALCULA_CHAVE=%s\n' "$chave" > "$CONFIG")
        echo "Chave de acesso criada. Para ver: sudo cat $CONFIG"
    fi
    # Chave separada para o PC mandar as pecas fatiadas: so abre essa entrada.
    if ! grep -q '^CALCULA_CHAVE_FATIAMENTO=.' "$CONFIG"; then
        printf '\nCALCULA_CHAVE_FATIAMENTO=%s\n' "$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')" >> "$CONFIG"
        echo "Chave de fatiamento criada."
    fi

    systemctl stop calcula-api
    for m in "$SITE"/servidor/migracoes/[0-9]*.py; do
        echo "Migracao $(basename "$m"):"
        python3 "$m" ida "$BANCO" || voltar
    done
    chown -R calcula:calcula "$BASE/dados"
    chmod 750 "$BASE/dados"
    cp "$SITE/servidor/calcula-api.service" "$UNIDADE"
    systemctl daemon-reload
    systemctl enable -q calcula-api
    systemctl start calcula-api || voltar
    # O Caddyfile e montado como arquivo: so o reinicio enxerga o novo.
    docker restart calcula-ai >/dev/null || voltar
    responde || voltar

    install -m 755 "$SITE/servidor/backup.sh" /opt/backup.sh
    echo "No ar: $(git -C "$SITE" log --oneline -1)"
    echo "Copia do banco de antes: $copia"
}

atualizar
exit 0
