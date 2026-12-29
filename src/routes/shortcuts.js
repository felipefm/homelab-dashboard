const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const store = require('../services/configStore');

const router = express.Router();

const iconsDir = path.join(path.dirname(store.CONFIG_PATH), 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

const ALLOWED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif'];

const upload = multer({
  storage: multer.diskStorage({
    destination: iconsDir,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    cb(null, ALLOWED_EXTENSIONS.includes(path.extname(file.originalname).toLowerCase()));
  },
});

router.get('/', async (req, res) => {
  res.json({
    shortcuts: await store.listShortcuts(),
    categoryOrder: await store.listCategoryOrder(),
  });
});

router.post('/', async (req, res) => {
  const { name, url } = req.body;
  if (!name || !url) {
    return res.status(400).json({ error: 'name e url são obrigatórios.' });
  }
  const shortcut = await store.createShortcut(req.body);
  res.status(201).json(shortcut);
});

router.put('/:id', async (req, res) => {
  const updated = await store.updateShortcut(req.params.id, req.body);
  if (!updated) return res.status(404).json({ error: 'Atalho não encontrado.' });
  res.json(updated);
});

router.delete('/:id', async (req, res) => {
  const ok = await store.deleteShortcut(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Atalho não encontrado.' });
  res.status(204).end();
});

router.post('/:id/reorder', async (req, res) => {
  const { direction } = req.body;
  if (!['up', 'down'].includes(direction)) {
    return res.status(400).json({ error: 'direction deve ser "up" ou "down".' });
  }
  const shortcuts = await store.reorderShortcut(req.params.id, direction);
  if (!shortcuts) return res.status(404).json({ error: 'Atalho não encontrado.' });
  res.json({ shortcuts });
});

router.post('/reorder-batch', async (req, res) => {
  const { category, orderedIds } = req.body;
  if (!category || !Array.isArray(orderedIds)) {
    return res.status(400).json({ error: 'category e orderedIds (array) são obrigatórios.' });
  }
  const shortcuts = await store.reorderCategory(category, orderedIds);
  res.json({ shortcuts });
});

router.get('/backup', async (req, res) => {
  const data = await store.exportStore();
  const filename = `homelab-dashboard-backup-${new Date().toISOString().slice(0, 10)}.json`;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(JSON.stringify(data, null, 2));
});

router.post('/restore', async (req, res) => {
  try {
    const shortcuts = await store.importStore(req.body);
    res.json({ shortcuts });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/icon', upload.single('icon'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Arquivo inválido ou não enviado (png, jpg, jpeg, svg, webp, gif — até 2MB).' });
  }
  res.status(201).json({ type: 'upload', value: `/icons/${req.file.filename}` });
});

module.exports = router;
