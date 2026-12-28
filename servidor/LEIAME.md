# Servidor de casa

O que faz o celular e o PC enxergarem os mesmos dados. Sem isto, o app
continua funcionando — só que cada aparelho guarda os seus.

```
navegador  ──►  Caddy (container, porta 8081)  ──┬──►  arquivos do site
                                                 └──►  /api  →  FastAPI (porta 8001)  →  SQLite
```

O Caddy serve o site e repassa `/api` para a API, então os dois moram no
mesmo endereço e o navegador não precisa lidar com origem cruzada.

Só o Caddy atende a rede. A API escuta em `172.17.0.1`, que só o container
alcança, e pede uma chave de acesso em tudo que lê ou grava dados.

## Arquivos

| Arquivo | Onde vive no servidor |
| --- | --- |
| `api/main.py` | roda de dentro do clone, em `/opt/calcula-ai/site/servidor/api` |
| `migracoes/` | roda de dentro do clone, pelo `atualizar.sh` |
| `atualizar.sh` | roda de dentro do clone |
| `Caddyfile` | montado no container do site |
| `calcula-api.service` | copiado para `/etc/systemd/system/` |
| `backup.sh` | copiado para `/opt/backup.sh`, chamado todo dia às 3h |
| (só no servidor) | `/etc/calcula-ai.env`, com a chave de acesso e a de fatiamento |

O banco fica em `/opt/calcula-ai/dados/calcula.db`, fora do clone.

## Atualizar

```sh
sudo sh /opt/calcula-ai/site/servidor/atualizar.sh
```

Ele guarda uma cópia do banco em `/opt/backups`, baixa o código, roda as
migrações, reinicia a API e o site e confere se responderam. Se a versão nova
não responder, volta para a anterior sozinho.

Na primeira vez o servidor ainda não tem esse arquivo. Pegue-o do GitHub sem
trocar a versão que está no ar, para ele saber para onde voltar:

```sh
sudo git -C /opt/calcula-ai/site fetch
sudo git -C /opt/calcula-ai/site show origin/main:servidor/atualizar.sh > ~/atualizar.sh
sudo sh ~/atualizar.sh
```

## Chave de acesso

O `atualizar.sh` cria a chave na primeira vez. Para ver:

```sh
sudo cat /etc/calcula-ai.env
```

Digite uma vez em cada aparelho, em **Ajustes → Servidor de casa**. Ela fica só
no aparelho: não vai no backup `.json` nem na sincronização. Para trocar, edite o
arquivo, rode `sudo systemctl restart calcula-api` e digite a nova nos aparelhos.

## Peças salvas no Bambu Studio

O `pc/enviar.py` olha a pasta dos projetos, fatia uma cópia de cada `FINAL - *.3mf`
novo e manda tempo e gramas para `POST /api/integracoes/fatiamento`. O app mostra o
custo em **Para confirmar** e pergunta o que fazer. O servidor nunca cria produto.

- Ligar no PC (Windows): `python pc/instalar_enviar.py --help` explica o que ele faz.
- A **chave de fatiamento** é outra, criada pelo `atualizar.sh`. Ela só entrega
  peças: não lê nem muda os dados do app.
- Cálculo descartado sai do banco. Ele só volta se o arquivo mudar.
- Um produto já ligado só pergunta de novo se o tempo ou o peso mudar mais de 15%,
  ou se mudar o material, o bico ou os arquivos da pasta.

## Instalação do zero

```sh
sudo git clone https://github.com/Mocelinc/calcula-ai.git /opt/calcula-ai/site
sudo mkdir -p /opt/calcula-ai/dados
sudo python3 -m venv /opt/calcula-ai/api/venv
sudo /opt/calcula-ai/api/venv/bin/pip install fastapi uvicorn
sudo docker run -d --name calcula-ai --restart unless-stopped -p 8081:80 \
  -v /opt/calcula-ai/site:/usr/share/caddy:ro \
  -v /opt/calcula-ai/site/servidor/Caddyfile:/etc/caddy/Caddyfile:ro \
  caddy:alpine
```

Coloque o banco do backup em `/opt/calcula-ai/dados/calcula.db`, copie
`calcula-api.service` para `/etc/systemd/system/` e rode o `atualizar.sh`. O
agendamento do backup é uma linha em `/etc/cron.d/backup-servidor`:
`0 3 * * * root /opt/backup.sh`.

## Backup e restauração

Todo dia às 3h o servidor guarda a configuração do Cosmos e o banco em
`/opt/backups`, por 7 dias. Como isso fica no mesmo disco, o PC busca uma cópia
por dia (`pc/copiar_backup.py`), abre o banco para conferir e guarda as 30 últimas.
Cada backup anota a hora em `/opt/calcula-ai/dados/ultimo-backup`. O app lê por
`GET /api/backup` e avisa na tela Hoje quando a cópia atrasa.

Para restaurar o banco: pare a API, troque o arquivo e ligue de novo.

```sh
sudo systemctl stop calcula-api
sudo tar xzf /opt/backups/servidor-AAAA-MM-DD.tar.gz -C / opt/calcula-ai/dados/calcula.db
for m in /opt/calcula-ai/site/servidor/migracoes/[0-9]*.py; do sudo python3 "$m" ida /opt/calcula-ai/dados/calcula.db; done
sudo chown calcula:calcula /opt/calcula-ai/dados/calcula.db
sudo systemctl start calcula-api
```

Os aparelhos que já tinham dados mais novos juntam os deles de volta na próxima
sincronização. Se a ideia é voltar no tempo de verdade, use o backup `.json` em
Ajustes: ele vale para todos.

## Como a sincronização pensa

São onze coleções: rolos, produtos, registros, movimentos (os acertos de saldo
dos rolos), despesas, impressoras, ajustes, negócio, clientes, pedidos e pagamentos. Cada uma viaja inteira, com um número de versão que só o servidor aumenta.

1. O aparelho manda a coleção dizendo de qual versão partiu.
2. Se o servidor ainda está nessa versão, grava e aumenta o número.
3. Se outro aparelho gravou antes, o servidor recusa (409) e devolve a versão atual.
   O aparelho junta as duas e manda de novo.

Para juntar (`js/base/sincronia.js`), o aparelho compara os dois lados com a última
versão que os dois tinham em comum:

- item novo em qualquer lado entra;
- campos diferentes do mesmo item valem os dois;
- mesmo campo mudado nos dois lados: vale o de quem sincronizou por último;
- item excluído de um lado e editado do outro: a edição fica.

Aparelho novo recebe tudo do servidor e não manda os exemplos de fábrica.

As **fotos dos produtos** viajam à parte, uma por vez, pelas rotas
`GET/PUT/DELETE /api/foto/{id}`. O navegador já reduz cada foto para 600 px em
WebP, então são uns 30 a 60 KB cada. Foto não se edita: trocar gera um código
novo e apaga o antigo.
