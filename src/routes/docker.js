const express = require('express');
const dockerService = require('../services/dockerService');
const store = require('../services/configStore');

const router = express.Router();

function normalizeName(name) {
  return (name || '').trim().toLowerCase();
}

// Containers em network_mode: host não têm portas publicadas na API do Docker
// (o container usa a rede do host diretamente). Em vez de inspecionar sockets/
// processos do host (pid: host, SYS_PTRACE), usamos a porta cadastrada
// manualmente no atalho correspondente (casado por nome), quando existir.
async function attachHostNetworkPorts(containers) {
  const withHostNetwork = containers.some((c) => c.ports.length === 0 && c.networkMode === 'host');
  if (!withHostNetwork) return containers;

  const shortcuts = await store.listShortcuts();
  return containers.map((c) => {
    if (c.ports.length > 0 || c.networkMode !== 'host') return c;
    const match = shortcuts.find((s) => normalizeName(s.name) === normalizeName(c.name));
    if (!match || !match.port) return c;
    return { ...c, hostNetworkPort: match.port };
  });
}

router.get('/containers', async (req, res) => {
  try {
    const containers = await attachHostNetworkPorts(await dockerService.listContainers());
    res.json({ containers, checkedAt: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({
      error: 'Não foi possível consultar o Docker.',
      details: err.message,
    });
  }
});

module.exports = router;
