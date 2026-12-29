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

function toNames(value) {
  return Array.isArray(value) ? value.filter((v) => typeof v === 'string' && v.trim()) : [];
}

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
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
    // Guarda o arquivo ilegível antes que uma gravação o substitua.
    await fsp.copyFile(CONFIG_PATH, `${CONFIG_PATH}.corrompido`).catch(() => {});
    return emptyStore();
  }
}

// Grava em arquivo temporário e renomeia: quem lê nunca vê um JSON pela metade.
async function writeStore(data) {
  const tmp = `${CONFIG_PATH}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
  await fsp.rename(tmp, CONFIG_PATH);
}

// Alterações entram em fila, para uma não sobrescrever a outra.
// `change` devolve undefined quando não há nada a gravar.
let queue = Promise.resolve();
function mutate(change) {
  const run = queue.then(async () => {
    const store = await readStore();
    const result = change(store);
    if (result !== undefined) await writeStore(store);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

function byOrder(a, b) {
  return a.order - b.order;
}

function nextOrder(store, category, exceptId) {
  return store.shortcuts
    .filter((s) => s.category === category && s.id !== exceptId)
    .reduce((max, s) => Math.max(max, s.order ?? 0), -1) + 1;
}

async function listShortcuts() {
  const { shortcuts } = await readStore();
  return [...shortcuts].sort(byOrder);
}

// Ordem de exibição das categorias; as ausentes entram no fim, em ordem alfabética.
async function listCategoryOrder() {
  return toNames((await readStore()).categoryOrder);
}

async function listHiddenContainers() {
  return toNames((await readStore()).hiddenContainers);
}

function setContainerHidden(name, hidden) {
  return mutate((store) => {
    const names = new Set(toNames(store.hiddenContainers));
    if (hidden) names.add(name); else names.delete(name);
    store.hiddenContainers = [...names].sort();
    return store.hiddenContainers;
  });
}

function createShortcut(input) {
  return mutate((store) => {
    const category = input.category?.trim() || 'Geral';
    const shortcut = {
      id: crypto.randomUUID(),
      name: input.name,
      url: input.url,
      category,
      color: input.color || null,
      icon: input.icon && input.icon.type ? input.icon : { type: 'none', value: '' },
      port: toPort(input.port),
      family: Boolean(input.family),
      container: input.container || null,
      hidden: false,
      order: nextOrder(store, category),
    };
    store.shortcuts.push(shortcut);
    return shortcut;
  });
}

async function updateShortcut(id, input) {
  const updated = await mutate((store) => {
    const idx = store.shortcuts.findIndex((s) => s.id === id);
    if (idx === -1) return undefined;

    const current = store.shortcuts[idx];
    const next = {
      ...current,
      name: input.name ?? current.name,
      url: input.url ?? current.url,
      category: input.category?.trim() || current.category,
      color: input.color !== undefined ? input.color : current.color,
      icon: input.icon && input.icon.type ? input.icon : current.icon,
      port: input.port !== undefined ? toPort(input.port) : current.port,
      family: input.family !== undefined ? Boolean(input.family) : Boolean(current.family),
      container: input.container !== undefined ? input.container || null : current.container || null,
      hidden: input.hidden !== undefined ? Boolean(input.hidden) : Boolean(current.hidden),
    };

    // Apontar o atalho para outro endereço desfaz o vínculo com o container.
    if (input.container === undefined && parseUrl(next.url)?.host !== parseUrl(current.url)?.host) {
      next.container = null;
    }
    // Ao trocar de categoria, entra no fim da nova em vez de disputar posição.
    if (next.category !== current.category) next.order = nextOrder(store, next.category, id);

    store.shortcuts[idx] = next;
    return next;
  });
  return updated || null;
}

async function deleteShortcut(id) {
  const removed = await mutate((store) => {
    const idx = store.shortcuts.findIndex((s) => s.id === id);
    if (idx === -1) return undefined;
    return store.shortcuts.splice(idx, 1);
  });
  return Boolean(removed);
}

async function reorderShortcut(id, direction) {
  const { shortcuts } = await readStore();
  if (!shortcuts.some((s) => s.id === id)) return null;

  await mutate((store) => {
    const target = store.shortcuts.find((s) => s.id === id);
    if (!target) return undefined;
    const siblings = store.shortcuts
      .filter((s) => s.category === target.category && !s.hidden)
      .sort(byOrder);
    const from = siblings.indexOf(target);
    const to = direction === 'up' ? from - 1 : from + 1;
    if (from === -1 || !siblings[to]) return undefined;
    [siblings[from], siblings[to]] = [siblings[to], siblings[from]];
    siblings.forEach((s, index) => { s.order = index; });
    return true;
  });
  return listShortcuts();
}

// Aplica a ordem completa de uma categoria. Atalhos vindos de outra categoria
// (arrastados entre grupos) passam a pertencer a ela.
async function reorderCategory(category, orderedIds) {
  await mutate((store) => {
    const byId = new Map(store.shortcuts.map((s) => [s.id, s]));
    orderedIds.forEach((id, index) => {
      const shortcut = byId.get(id);
      if (shortcut) Object.assign(shortcut, { category, order: index });
    });
    return true;
  });
  return listShortcuts();
}

// Host usado nos links do próprio servidor: o endereço de rede local mais comum
// entre os atalhos, ou aquele pelo qual o painel foi aberto se não houver nenhum.
async function serverHost(fallback) {
  const count = new Map();
  for (const s of (await readStore()).shortcuts) {
    const host = parseUrl(s.url)?.hostname;
    if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host || '')) {
      count.set(host, (count.get(host) || 0) + 1);
    }
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] || fallback;
}

// Grava em cada atalho o nome do container que publica a porta da sua URL. Com o
// vínculo salvo, dá para seguir uma troca de porta e avisar se o container sumir.
// Só vale para URLs do próprio servidor (ver serverHost).
function linkContainers(containers, hostname) {
  const names = new Set(containers.map((c) => c.name));
  const candidates = [...containers].sort((a, b) => (b.state === 'running') - (a.state === 'running'));

  return mutate((store) => {
    let changed = false;
    for (const s of store.shortcuts) {
      const url = parseUrl(s.url);
      if ((s.container && names.has(s.container)) || !url || url.hostname !== hostname) continue;
      const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
      const match = candidates.find((c) => c.hostNetworkPort === port
        || c.ports.some((p) => p.type === 'tcp' && p.publicPort === port));
      if (!match) continue;
      s.container = match.name;
      changed = true;
    }
    return changed || undefined;
  });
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
      family: Boolean(s.family),
      container: typeof s.container === 'string' && s.container ? s.container : null,
      hidden: Boolean(s.hidden),
      order: Number.isFinite(s.order) ? s.order : idx,
    }))
    .filter((s) => s.name && s.url);

  await mutate((store) => {
    store.shortcuts = shortcuts;
    store.categoryOrder = toNames(data.categoryOrder);
    store.hiddenContainers = toNames(data.hiddenContainers);
    return true;
  });
  return shortcuts;
}

module.exports = {
  CONFIG_PATH,
  listShortcuts,
  listCategoryOrder,
  listHiddenContainers,
  setContainerHidden,
  createShortcut,
  updateShortcut,
  deleteShortcut,
  reorderShortcut,
  reorderCategory,
  serverHost,
  linkContainers,
  exportStore,
  importStore,
};
