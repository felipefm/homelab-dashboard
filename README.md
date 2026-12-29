# 🏰 Homelab Dashboard

> *Todo reino disperso precisa de um farol.*
> *Todo servidor que hospeda dezenas de serviços silenciosos precisa de uma torre de onde se possa avistá-los todos, de uma vez, sem descer às masmorras para contá-los um a um.*

Era uma vez um homelab. Não um castelo de pedra, mas de contêineres — dezenas deles, cada um acendendo sua própria luz em alguma porta esquecida, cada um um pequeno reino autônomo falando um dialeto de portas TCP que só o administrador da casa compreendia de cor. Para chegar a qualquer um deles era preciso lembrar um endereço, decorar uma porta, digitar um IP como quem recita um feitiço malfeito.

Este projeto é o farol que se ergue no centro desse território. Uma torre simples, sem fosso, sem exércitos, sem magia obscura — apenas vidro, luz e um mapa. De um lado, ela acende **atalhos**: portas para os serviços que você já conhece, organizados por reino (categoria), com o brasão (ícone) e a cor de cada um. Do outro, ela consulta os próprios alicerces — fala diretamente com o Docker, sem espionar a rede, sem varrer portas como um batedor sorrateiro — e revela quem está vivo, com que nome, em que porta.

Não há masmorras escondidas neste código. Nenhuma varredura oculta, nenhuma autenticação forjada às pressas, nenhum encanto além do necessário. Leve como um pergaminho, não como um grimório de mil páginas.

---

![Tela principal: métricas do servidor, alertas, containers novos e atalhos por categoria](Docs/imagens/servicos.png)

<sub>Os serviços, endereços e números das imagens são fictícios.</sub>

## O que este farol enxerga

**🔗 Atalhos** — cartões clicáveis para qualquer serviço do seu reino, interno ou externo. Nome, URL, ícone (upload próprio, link direto, ou o acervo de [Simple Icons](https://simpleicons.org)), categoria e cor. Tudo se edita no próprio cartão, sem abrir o pergaminho JSON, e quase todo gesto pode ser desfeito. Se a ordem não agradar, basta arrastar o cartão para o lugar certo, inclusive para outra categoria.

**🚦 Sinais de cada torre** — cada cartão mostra se o contêiner está no ar, há quanto tempo e se passa no teste de saúde. Os auxiliares do mesmo projeto Compose (banco, cache) contam junto. Quando algo cai ou adoece, o aviso sobe para o topo da página.

**🔭 Recém-chegados** — um contêiner novo com porta publicada aparece sozinho, com nome e categoria sugeridos. Você decide: adicionar, personalizar ou ocultar. E se um serviço conhecido mudar de porta, o atalho o acompanha.

**🌡️ A saúde do castelo** — CPU, memória, temperatura e discos do servidor, memória por serviço e o histórico de ocupação dos discos. Lido de `/proc` e `/sys`, sem privilégio extra nem agente instalado.

**📖 Logs e reinício** — as últimas linhas de qualquer contêiner e um botão para reiniciá-lo, com confirmação.

**👪 Tela Família** — só os cartões que você escolher, grandes e sem detalhes técnicos, para quem não quer saber o que é uma porta TCP.

**📜 A fonte da verdade** — os atalhos vivem em um único `shortcuts.json`, em disco, fora do contêiner. Apague o contêiner, reconstrua-o, mova-o de servidor: o mapa permanece. Pela interface, você exporta esse pergaminho (backup) ou restaura um existente.

Tudo isso vem de uma consulta direta à API do Docker (via `dockerode`). Nada de nmap, nada de varredura de rede — o Docker já sabe o que expõe. Para os poucos súditos que vivem em `network_mode: host` (o Plex é o caso clássico) e não mostram porta nenhuma, basta informá-la no atalho.

| | |
|---|---|
| ![Aba Sistema, com o uso dos discos e a memória por serviço](Docs/imagens/sistema.png) | ![Detalhes de um cartão, com os contêineres do projeto](Docs/imagens/detalhes.png) |
| **Sistema:** discos ao longo do tempo e memória por serviço | **Detalhes:** cada contêiner do serviço, com logs e reinício |
| ![Revisão dos contêineres novos](Docs/imagens/revisar.png) | ![Logs de um contêiner](Docs/imagens/logs.png) |
| **Recém-chegados:** adicionar, personalizar ou ocultar | **Logs:** as últimas linhas, sem abrir um terminal |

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
| `METRICS_DISKS` | `Sistema=/etc/localtime,Dados=/app/config` | discos exibidos, no formato `Nome=caminho no contêiner` |
| `ALLOWED_HOSTS` | (vazio) | outros nomes de host em que logs e reinício funcionam, separados por vírgula |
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
      docker.js            # contêineres, logs e reinício
      metrics.js           # CPU, memória, temperatura e discos
    services/
      configStore.js      # leitura/escrita do shortcuts.json
      dockerService.js    # ponte com o dockerode
      containerControl.js # leitura de logs e reinício
      metricsService.js   # leitura de /proc, /sys e discos
      diskHistory.js      # um ponto por dia do uso dos discos
      localHost.js        # limita logs e reinício à rede local
  public/                # frontend estático — HTML, CSS, JS puro
  config/
    shortcuts.example.json
  Docs/
    REFERENCIA.md          # API, variáveis, formato dos dados
    imagens/               # as imagens deste README
  Dockerfile
  docker-compose.example.yml
```

Sem framework SPA, sem build step, sem transpilador. O frontend é servido como arquivo estático pelo próprio Express — o suficiente para uma torre, não uma catedral.

---

## Sobre o guardião do portão

**Não há login.** Quem alcança a porta do painel pode ler os logs dos contêineres (que às vezes guardam senhas e tokens) e reiniciá-los. Mantenha a torre dentro das muralhas: rede local ou VPN, como o Tailscale, e **nunca exposta à internet**. Logs e reinício só respondem por IP ou nome de rede local, o que barra outros sites abertos no navegador, mas não substitui a muralha.

Montar `/var/run/docker.sock` direto no contêiner dá a ele, na prática, privilégios equivalentes a root no host — mesmo montado como somente leitura. Se isso pesar na sua consciência, ative o serviço `docker-socket-proxy` comentado em `docker-compose.example.yml`: ele restringe a API do Docker à leitura de contêineres e ao reinício, um guardião mais discreto para o portão. Para uma torre que só observa, remova dele a linha `ALLOW_RESTARTS`.

## Fronteiras do reino

Este farol não persegue tudo que se move na rede. Deliberadamente ficam de fora:

- Varredura de rede/portas fora do Docker (nada de nmap)
- Autenticação ou múltiplos usuários — pensado para redes locais ou Tailscale
- Descoberta de dispositivos na rede — só os contêineres deste Docker são notados; o resto você cadastra
- Criar, atualizar ou apagar contêineres — o farol ilumina e, no máximo, reacende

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
