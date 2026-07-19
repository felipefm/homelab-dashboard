const express = require('express');
const dockerService = require('../services/dockerService');

const router = express.Router();

router.get('/containers', async (req, res) => {
  try {
    const containers = await dockerService.listContainers();
    res.json({ containers, checkedAt: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({
      error: 'Não foi possível consultar o Docker.',
      details: err.message,
    });
  }
});

module.exports = router;
