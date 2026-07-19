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
      "order": 0
    }
  ]
}
```

`icon.type` aceita: `none`, `url` (link direto para uma imagem), `simple-icons` (slug em [simpleicons.org](https://simpleicons.org), resolvido via `cdn.simpleicons.org`) ou `upload` (arquivo salvo em `config/icons/`, servido em `/icons/<arquivo>`).

`order` define a posição do atalho dentro da própria categoria.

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
| POST | `/api/shortcuts/icon` | upload de ícone (`multipart/form-data`, campo `icon`, até 2MB) |
| GET | `/api/containers` | consulta a API do Docker e lista containers ativos com portas publicadas |

## Consulta de containers

`GET /api/containers` fala diretamente com a API do Docker via `dockerode` — não há varredura de rede nem nmap. O gatilho de atualização é sempre client-side: ao carregar a página, pelo botão "Atualizar agora", ou por um `setInterval` no navegador quando `SCAN_INTERVAL_MINUTES > 0`.
