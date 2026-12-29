const os = require('os');
const express = require('express');
const dockerService = require('../services/dockerService');
const store = require('../services/configStore');
const control = require('../services/containerControl');
const { requireLocalHost } = require('../services/localHost');

const router = express.Router();

function normalizeName(name) {
  return (name || '').trim().toLowerCase();
}

// Containers em network_mode: host não têm portas publicadas na API do Docker
// (o container usa a rede do host diretamente). Em vez de inspecionar sockets/
// processos do host (pid: host, SYS_PTRACE), usamos a porta cadastrada
// manualmente no atalho correspondente (pelo vínculo ou pelo nome), quando existir.
async function attachHostNetworkPorts(containers) {
  const withHostNetwork = containers.some((c) => c.ports.length === 0 && c.networkMode === 'host');
  if (!withHostNetwork) return containers;

  const shortcuts = await store.listShortcuts();
  return containers.map((c) => {
    if (c.ports.length > 0 || c.networkMode !== 'host') return c;
    const match = shortcuts.find((s) => s.port && s.container === c.name)
      || shortcuts.find((s) => s.port && normalizeName(s.name) === normalizeName(c.name));
    if (!match) return c;
    return { ...c, hostNetworkPort: match.port };
  });
}

router.get('/containers', async (req, res) => {
  try {
    const containers = await attachHostNetworkPorts(await dockerService.listContainers());
    const serverHost = await store.serverHost(req.hostname);
    await store.linkContainers(containers, serverHost);
    res.json({
      // O hostname padrão de um container é o próprio id: assim o painel se reconhece.
      containers: containers.map((c) => ({ ...c, self: c.id === os.hostname() })),
      hiddenContainers: await store.listHiddenContainers(),
      serverHost,
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      error: 'Não foi possível consultar o Docker.',
      details: err.message,
    });
  }
});

router.put('/containers/:name/hidden', async (req, res) => {
  if (typeof req.body.hidden !== 'boolean') {
    return res.status(400).json({ error: 'hidden deve ser true ou false.' });
  }
  res.json({ hiddenContainers: await store.setContainerHidden(req.params.name, req.body.hidden) });
});

function sendError(res, err) {
  const known = Boolean(err.status);
  if (!known) console.error(err.message);
  res.status(known ? err.status : 503).json({ error: known ? err.message : 'O Docker não conseguiu concluir o pedido.', details: err.message });
}

router.get('/containers/:name/logs', requireLocalHost, async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store').json(await control.logs(req.params.name, req.query.lines));
  } catch (err) {
    sendError(res, err);
  }
});

// Exigir JSON com o nome impede que outro site dispare o reinício com um
// formulário: o navegador só envia JSON para outra origem com autorização dela.
router.post('/containers/:name/restart', requireLocalHost, async (req, res) => {
  if (req.body?.confirm !== req.params.name) {
    return res.status(400).json({ error: 'Confirme o nome do container.' });
  }
  try {
    await control.restart(req.params.name);
    res.status(204).end();
  } catch (err) {
    sendError(res, err);
  }
});

module.exports = router;
