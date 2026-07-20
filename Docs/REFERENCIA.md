# Referência técnica

## Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | porta interna do Express |
| `CONFIG_PATH` | `/app/config/shortcuts.json` | onde os atalhos são lidos/gravados |
| `SCAN_INTERVAL_MINUTES` | `0` | intervalo (min) do scan automático de containers no frontend; `0` desativa |
| `TZ` | `America/Sao_Paulo` | fuso horário do container |
| `DOCKER_SOCKET_PATH` | `/var/run/docker.sock` | socket ou endpoint TCP do Docker (aceita `tcp://host:porta`) |

## Formato de `shortcuts.json`

```json
{
  "shortcuts": [
    {
      "id": "uuid",
      "name": "Plex",
      "url": "http://192.168.0.11:32400",
      "category": "Mídia",
      "color": "#e5a00d",
      "icon": { "type": "simple-icons", "value": "plex" },
      "port": 32400,
      "order": 0
    }
  ]
}
```

`icon.type` aceita: `none`, `url` (link direto para uma imagem), `simple-icons` (slug em [simpleicons.org](https://simpleicons.org), resolvido via `cdn.simpleicons.org`) ou `upload` (arquivo salvo em `config/icons/`, servido em `/icons/<arquivo>`).

`order` define a posição do atalho dentro da própria categoria.

`port` é opcional (inteiro entre 1 e 65535, ou `null`) e só é relevante para containers Docker que rodam em `network_mode: host` — ver [Mapa de containers e `network_mode: host`](#mapa-de-containers-e-network_mode-host) abaixo.

## API

| Método | Rota | Descrição |
|---|---|---|
| GET | `/health` | status do serviço |
| GET | `/api/settings` | expõe `scanIntervalMinutes` para o frontend |
| GET | `/api/shortcuts` | lista atalhos |
| POST | `/api/shortcuts` | cria atalho (`name`, `url` obrigatórios) |
| PUT | `/api/shortcuts/:id` | edita atalho |
| DELETE | `/api/shortcuts/:id` | remove atalho |
| POST | `/api/shortcuts/:id/reorder` | `{ "direction": "up" \| "down" }`, reordena dentro da categoria |
| POST | `/api/shortcuts/reorder-batch` | `{ "category", "orderedIds": [...] }`, aplica a nova ordem completa de uma categoria (usado pelo drag-and-drop) |
| POST | `/api/shortcuts/icon` | upload de ícone (`multipart/form-data`, campo `icon`, até 2MB) |
| GET | `/api/shortcuts/backup` | baixa o `shortcuts.json` atual como arquivo para download |
| POST | `/api/shortcuts/restore` | recebe um JSON no formato de `shortcuts.json` e substitui todos os atalhos atuais |
| GET | `/api/containers` | consulta a API do Docker e lista containers ativos com portas publicadas |

## Reordenar arrastando (drag-and-drop)

Na tela principal, os cards de atalho podem ser arrastados dentro da própria categoria. Ao soltar, o frontend envia a nova ordem completa via `POST /api/shortcuts/reorder-batch`, que reescreve o campo `order` de cada atalho daquela categoria. A reordenação não cruza categorias — só rearranja atalhos dentro do mesmo grupo.

## Backup e restauração

Pela interface ("Gerenciar atalhos" → seção "Backup e restauração"):

- **Exportar** baixa o `shortcuts.json` atual (nome, URL, categoria, cor, ícone e ordem).
- **Importar** lê um arquivo JSON local e envia para `POST /api/shortcuts/restore`, que **substitui integralmente** os atalhos existentes.

Arquivos de ícone enviados por `upload` (salvos em `config/icons/`) não fazem parte do backup — apenas a referência ao caminho é exportada. Se um backup for restaurado em outro ambiente (ou após perda de `config/icons/`), esses ícones precisam ser reenviados manualmente.

## Consulta de containers

`GET /api/containers` fala diretamente com a API do Docker via `dockerode` — não há varredura de rede nem nmap. O gatilho de atualização é sempre client-side: ao carregar a página, pelo botão "Atualizar agora", ou por um `setInterval` no navegador quando `SCAN_INTERVAL_MINUTES > 0`.

## Mapa de containers e `network_mode: host`

Containers que rodam com `network_mode: host` (caso típico do Plex) usam a rede do host diretamente, então a API do Docker não retorna portas publicadas para eles — o `dockerode` mostra `Ports: []`, mesmo com o serviço ativo.

Para não depender de inspeção do host (montar `pid: host` no container e ler `/proc`/sockets, ou exigir a capability `SYS_PTRACE`) — custo de permissão que não compensa para esse caso —, a resolução é feita por convenção simples em `GET /api/containers`:

1. Para cada container sem portas publicadas, verifica-se `HostConfig.NetworkMode === 'host'` (campo já presente na listagem padrão da API do Docker, sem privilégio adicional).
2. Se for o caso, procura-se um atalho em `shortcuts.json` cujo `name` combine (case-insensitive) com o nome do container.
3. Se esse atalho tiver `port` definido, a resposta inclui `hostNetworkPort: <port>` para aquele container, e o frontend exibe essa porta em vez de "sem portas publicadas".

Containers sem portas publicadas que **não** estão em `network_mode: host` (ex.: serviços internos como `immich-postgres`, `immich-redis`, `immich-machine-learning` ou o `watchtower`) não passam por essa resolução — continuam exibidos como "sem portas publicadas", como antes.
