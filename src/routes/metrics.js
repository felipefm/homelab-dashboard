const express = require('express');
const metrics = require('../services/metricsService');
const diskHistory = require('../services/diskHistory');
const dockerService = require('../services/dockerService');

const router = express.Router();

// Várias telas abertas compartilham a mesma leitura.
function cached(ms, load) {
  let at = 0;
  let value;
  return () => {
    if (!value || Date.now() - at > ms) {
      at = Date.now();
      value = load();
      value.catch(() => { value = null; });
    }
    return value;
  };
}

const host = cached(5000, () => metrics.readHost());
const memory = cached(30000, () => dockerService.containersMemory());
const system = cached(60 * 60 * 1000, () => dockerService.systemName());

router.get('/', async (req, res) => {
  const [reading, osName] = await Promise.all([host(), system().catch(() => null)]);
  res.json({ ...reading, machine: { ...reading.machine, os: osName } });
});

router.get('/disks/history', async (req, res) => {
  res.json({ days: await diskHistory.list() });
});

router.get('/containers', async (req, res) => {
  try {
    res.json({ containers: await memory() });
  } catch (err) {
    res.status(503).json({ error: 'Não foi possível consultar o Docker.', details: err.message });
  }
});

module.exports = router;
