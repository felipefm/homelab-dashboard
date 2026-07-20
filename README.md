# 🏰 Homelab Dashboard

> *Todo reino disperso precisa de um farol.*
> *Todo servidor que hospeda dezenas de serviços silenciosos precisa de uma torre de onde se possa avistá-los todos, de uma vez, sem descer às masmorras para contá-los um a um.*

Era uma vez um homelab. Não um castelo de pedra, mas de contêineres — dezenas deles, cada um acendendo sua própria luz em alguma porta esquecida, cada um um pequeno reino autônomo falando um dialeto de portas TCP que só o administrador da casa compreendia de cor. Para chegar a qualquer um deles era preciso lembrar um endereço, decorar uma porta, digitar um IP como quem recita um feitiço malfeito.

Este projeto é o farol que se ergue no centro desse território. Uma torre simples, sem fosso, sem exércitos, sem magia obscura — apenas vidro, luz e um mapa. De um lado, ela acende **atalhos**: portas para os serviços que você já conhece, organizados por reino (categoria), com o brasão (ícone) e a cor de cada um. Do outro, ela consulta os próprios alicerces — fala diretamente com o Docker, sem espionar a rede, sem varrer portas como um batedor sorrateiro — e revela quem está vivo, com que nome, em que porta.

Não há masmorras escondidas neste código. Nenhuma varredura oculta, nenhuma autenticação forjada às pressas, nenhum encanto além do necessário. Leve como um pergaminho, não como um grimório de mil páginas.

---

## O que este farol enxerga

**🔗 Atalhos** — cartões clicáveis para qualquer serviço do seu reino, interno ou externo. Nome, URL, ícone (upload próprio, link direto, ou o acervo de [Simple Icons](https://simpleicons.org)), categoria e cor. Tudo editável pela própria interface — sem precisar abrir o pergaminho JSON manualmente. E, se a ordem não agradar, basta arrastar o cartão para o lugar certo, direto na tela principal.

**🐳 Mapa de contêineres** — uma consulta direta à API do Docker (via `dockerode`), revelando nome, imagem e portas publicadas de cada contêiner ativo. Atualiza sozinho ao abrir a página, em intervalos que você define, ou a qualquer momento com um botão. Nada de nmap, nada de varredura de rede — o Docker já sabe o que expõe, e é só isso que perguntamos a ele. Para os poucos súditos que vivem em `network_mode: host` (o Plex é o caso clássico) e por isso não aparecem com porta nenhuma para o Docker, basta informar a porta manualmente no atalho correspondente — casado por nome, sem espiar processos do host.

**📜 A fonte da verdade** — tudo vive em um único `shortcuts.json`, em disco, fora do contêiner. Apague o contêiner, reconstrua-o, mova-o de servidor: o mapa permanece. E, pela própria interface, você pode exportar esse pergaminho para um arquivo (backup) ou importar um existente para restaurá-lo — sem precisar tocar no disco do servidor.

---

## Antes de acender a torre

- Docker e Docker Compose instalados no host
- Acesso ao socket do Docker (`/var/run/docker.sock`) ou a um proxy de socket

## O ritual de instalação

```bash
git clone https://github.com/felipefm/homelab-dashboard.git
cd homelab-dashboard

cp .env.example .env
cp docker-compose.example.yml docker-compose.yml
cp config/shortcuts.example.json config/shortcuts.json

# ajuste .env e docker-compose.yml ao seu ambiente antes de prosseguir

docker compose build
docker compose up -d
```

A torre acende em `http://<seu-host>:8090` (ou na porta que você definir em `EXTERNAL_PORT`).

### Desenvolvimento local, sem Docker

```bash
npm install
npm start
```

Por padrão, o servidor sobe em `http://localhost:3000` e lê/grava em `config/shortcuts.json`.

---

## As runas de configuração

Nenhum caminho fixo, nenhum IP gravado em pedra — tudo se ajusta por variáveis de ambiente:

| Variável | Padrão | O que faz |
|---|---|---|
| `PORT` | `3000` | porta interna onde o Express escuta |
| `CONFIG_PATH` | `/app/config/shortcuts.json` | onde os atalhos são lidos e gravados |
| `SCAN_INTERVAL_MINUTES` | `0` | intervalo do scan automático de contêineres; `0` desativa |
| `TZ` | `America/Sao_Paulo` | fuso horário do contêiner |
| `DOCKER_SOCKET_PATH` | `/var/run/docker.sock` | socket ou endpoint TCP do Docker (aceita `tcp://host:porta` para um proxy) |

Referência completa da API e do formato de `shortcuts.json` em [`Docs/REFERENCIA.md`](Docs/REFERENCIA.md).

---

## A arquitetura da torre

```
homelab-dashboard/
  src/
    server.js            # o coração: sobe o Express, liga as rotas
    routes/
      shortcuts.js        # CRUD dos atalhos + upload de ícone
      docker.js            # consulta à API do Docker
    services/
      configStore.js      # leitura/escrita do shortcuts.json
      dockerService.js    # ponte com o dockerode
  public/                # frontend estático — HTML, CSS, JS puro
  config/
    shortcuts.example.json
  Docs/
    REFERENCIA.md          # API, variáveis, formato dos dados
  Dockerfile
  docker-compose.example.yml
```

Sem framework SPA, sem build step, sem transpilador. O frontend é servido como arquivo estático pelo próprio Express — o suficiente para uma torre, não uma catedral.

---

## Sobre o guardião do portão

Montar `/var/run/docker.sock` direto no contêiner dá a ele, na prática, privilégios equivalentes a root no host — mesmo montado como somente leitura. Se isso pesar na sua consciência, ative o serviço `docker-socket-proxy` comentado em `docker-compose.example.yml`: ele restringe a API do Docker apenas à leitura de contêineres, um guardião mais discreto para o portão.

## Fronteiras do reino

Este farol não persegue tudo que se move na rede. Deliberadamente ficam de fora:

- Varredura de rede/portas fora do Docker (nada de nmap)
- Autenticação ou múltiplos usuários — pensado para redes locais ou Tailscale
- Descoberta automática de dispositivos — os atalhos são cadastrados por você, não farejados

## Atualizando a torre

Sem CI/CD, sem registry, sem Watchtower — a atualização é um gesto manual, deliberado:

```bash
git pull
docker compose build && docker compose up -d
```

---

## Licença

[MIT](LICENSE) — leve, permissiva, sem correntes.

*Que este farol ilumine seu homelab, e que você nunca mais precise decorar uma porta TCP de cor.*
