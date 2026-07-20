const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const CONFIG_PATH = process.env.CONFIG_PATH
  || path.join(__dirname, '..', '..', 'config', 'shortcuts.json');

function emptyStore() {
  return { shortcuts: [] };
}

function toPort(value) {
  const num = Number(value);
  return value !== undefined && value !== null && value !== '' && Number.isInteger(num) && num > 0 && num <= 65535
    ? num
    : null;
}

async function ensureFile() {
  try {
    await fsp.access(CONFIG_PATH);
  } catch {
    await fsp.mkdir(path.dirname(CONFIG_PATH), { recursive: true });
    await fsp.writeFile(CONFIG_PATH, JSON.stringify(emptyStore(), null, 2));
  }
}

async function readStore() {
  await ensureFile();
  const raw = await fsp.readFile(CONFIG_PATH, 'utf-8');
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data.shortcuts)) data.shortcuts = [];
    return data;
  } catch {
    return emptyStore();
  }
}

async function writeStore(data) {
  await fsp.writeFile(CONFIG_PATH, JSON.stringify(data, null, 2));
}

async function listShortcuts() {
  const { shortcuts } = await readStore();
  return [...shortcuts].sort((a, b) => a.order - b.order);
}

async function createShortcut(input) {
  const store = await readStore();
  const category = input.category?.trim() || 'Geral';
  const siblings = store.shortcuts.filter((s) => s.category === category);
  const maxOrder = siblings.reduce((max, s) => Math.max(max, s.order ?? 0), -1);

  const shortcut = {
    id: crypto.randomUUID(),
    name: input.name,
    url: input.url,
    category,
    color: input.color || null,
    icon: input.icon && input.icon.type ? input.icon : { type: 'none', value: '' },
    port: toPort(input.port),
    order: maxOrder + 1,
  };

  store.shortcuts.push(shortcut);
  await writeStore(store);
  return shortcut;
}

async function updateShortcut(id, input) {
  const store = await readStore();
  const idx = store.shortcuts.findIndex((s) => s.id === id);
  if (idx === -1) return null;

  const current = store.shortcuts[idx];
  store.shortcuts[idx] = {
    ...current,
    name: input.name ?? current.name,
    url: input.url ?? current.url,
    category: input.category?.trim() || current.category,
    color: input.color !== undefined ? input.color : current.color,
    icon: input.icon && input.icon.type ? input.icon : current.icon,
    port: input.port !== undefined ? toPort(input.port) : current.port,
  };

  await writeStore(store);
  return store.shortcuts[idx];
}

async function deleteShortcut(id) {
  const store = await readStore();
  const before = store.shortcuts.length;
  store.shortcuts = store.shortcuts.filter((s) => s.id !== id);
  await writeStore(store);
  return store.shortcuts.length < before;
}

async function reorderShortcut(id, direction) {
  const store = await readStore();
  const target = store.shortcuts.find((s) => s.id === id);
  if (!target) return null;

  const siblings = store.shortcuts
    .filter((s) => s.category === target.category)
    .sort((a, b) => a.order - b.order);
  const idx = siblings.findIndex((s) => s.id === id);
  const swapWith = direction === 'up' ? siblings[idx - 1] : siblings[idx + 1];
  if (!swapWith) return listShortcuts();

  const tmp = target.order;
  target.order = swapWith.order;
  swapWith.order = tmp;

  await writeStore(store);
  return listShortcuts();
}

async function reorderCategory(category, orderedIds) {
  const store = await readStore();
  const siblings = store.shortcuts.filter((s) => s.category === category);
  const byId = new Map(siblings.map((s) => [s.id, s]));

  orderedIds.forEach((id, index) => {
    const shortcut = byId.get(id);
    if (shortcut) shortcut.order = index;
  });

  await writeStore(store);
  return listShortcuts();
}

async function exportStore() {
  return readStore();
}

async function importStore(data) {
  if (!data || !Array.isArray(data.shortcuts)) {
    throw new Error('Formato de backup inválido: esperado objeto com "shortcuts" (array).');
  }

  const shortcuts = data.shortcuts
    .map((s, idx) => ({
      id: s.id || crypto.randomUUID(),
      name: String(s.name || '').trim(),
      url: String(s.url || '').trim(),
      category: String(s.category || '').trim() || 'Geral',
      color: s.color || null,
      icon: s.icon && s.icon.type ? s.icon : { type: 'none', value: '' },
      port: toPort(s.port),
      order: Number.isFinite(s.order) ? s.order : idx,
    }))
    .filter((s) => s.name && s.url);

  await writeStore({ shortcuts });
  return shortcuts;
}

module.exports = {
  CONFIG_PATH,
  listShortcuts,
  createShortcut,
  updateShortcut,
  deleteShortcut,
  reorderShortcut,
  reorderCategory,
  exportStore,
  importStore,
};
