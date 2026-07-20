const shortcutsGroupsEl = document.getElementById('shortcuts-groups');
const shortcutsEmptyEl = document.getElementById('shortcuts-empty');
const containersListEl = document.getElementById('containers-list');
const containersStatusEl = document.getElementById('containers-status');
const manageListEl = document.getElementById('manage-list');

const modal = document.getElementById('settings-modal');
const form = document.getElementById('shortcut-form');
const formError = document.getElementById('form-error');

const fieldId = document.getElementById('shortcut-id');
const fieldName = document.getElementById('field-name');
const fieldCategory = document.getElementById('field-category');
const fieldUrl = document.getElementById('field-url');
const fieldColor = document.getElementById('field-color');
const fieldPort = document.getElementById('field-port');
const fieldIconType = document.getElementById('field-icon-type');
const fieldIconValue = document.getElementById('field-icon-value');
const fieldIconUpload = document.getElementById('field-icon-upload');
const iconValueWrap = document.getElementById('icon-value-wrap');
const iconUploadWrap = document.getElementById('icon-upload-wrap');

function iconUrl(icon, color) {
  if (!icon || icon.type === 'none' || !icon.value) return null;
  if (icon.type === 'simple-icons') {
    const hex = color ? color.replace('#', '') : '';
    return `https://cdn.simpleicons.org/${icon.value}${hex ? '/' + hex : ''}`;
  }
  return icon.value;
}

function initials(name) {
  return (name || '?').trim().slice(0, 2).toUpperCase();
}

async function api(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Erro ${res.status}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

// ---- Atalhos ----

async function loadShortcuts() {
  const { shortcuts } = await api('/api/shortcuts');
  renderShortcuts(shortcuts);
  renderManageList(shortcuts);
}

function renderShortcuts(shortcuts) {
  shortcutsGroupsEl.innerHTML = '';
  shortcutsEmptyEl.hidden = shortcuts.length > 0;

  const byCategory = new Map();
  for (const s of shortcuts) {
    if (!byCategory.has(s.category)) byCategory.set(s.category, []);
    byCategory.get(s.category).push(s);
  }

  for (const category of [...byCategory.keys()].sort()) {
    const group = document.createElement('div');
    group.className = 'category-group';

    const title = document.createElement('h3');
    title.className = 'category-title';
    title.textContent = category;
    group.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'cards-grid';

    for (const s of byCategory.get(category).sort((a, b) => a.order - b.order)) {
      const card = document.createElement('a');
      card.className = 'shortcut-card';
      card.href = s.url;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';
      card.draggable = true;
      card.dataset.id = s.id;
      if (s.color) card.style.borderColor = s.color;

      const url = iconUrl(s.icon, s.color);
      if (url) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        img.onerror = () => { img.replaceWith(fallbackIcon(s)); };
        card.appendChild(img);
      } else {
        card.appendChild(fallbackIcon(s));
      }

      const label = document.createElement('span');
      label.textContent = s.name;
      card.appendChild(label);

      attachCardDrag(card);
      grid.appendChild(card);
    }

    attachGridDrop(grid, category);
    group.appendChild(grid);
    shortcutsGroupsEl.appendChild(group);
  }
}

// ---- Drag and drop de cards ----

function attachCardDrag(card) {
  card.addEventListener('dragstart', () => {
    card.classList.add('dragging');
  });
  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
  });
  card.addEventListener('click', (e) => {
    if (card.dataset.justDragged) {
      e.preventDefault();
      delete card.dataset.justDragged;
    }
  });
}

function attachGridDrop(grid, category) {
  grid.addEventListener('dragover', (e) => {
    e.preventDefault();
    const dragging = grid.querySelector('.dragging');
    if (!dragging) return;
    const afterEl = cardAfterPoint(grid, e.clientX, e.clientY);
    if (afterEl == null) {
      grid.appendChild(dragging);
    } else if (afterEl !== dragging) {
      grid.insertBefore(dragging, afterEl);
    }
  });

  grid.addEventListener('drop', async (e) => {
    e.preventDefault();
    const dragging = grid.querySelector('.dragging');
    if (dragging) dragging.dataset.justDragged = '1';
    const orderedIds = [...grid.querySelectorAll('.shortcut-card')].map((c) => c.dataset.id);
    try {
      await api('/api/shortcuts/reorder-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, orderedIds }),
      });
    } catch (err) {
      console.error(err);
      loadShortcuts();
    }
  });
}

function cardAfterPoint(grid, x, y) {
  const cards = [...grid.querySelectorAll('.shortcut-card:not(.dragging)')];
  if (cards.length === 0) return null;

  let nearest = null;
  let nearestDist = Infinity;
  for (const card of cards) {
    const box = card.getBoundingClientRect();
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const dist = (x - cx) ** 2 + (y - cy) ** 2;
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = card;
    }
  }

  const box = nearest.getBoundingClientRect();
  const isAfter = x > box.left + box.width / 2;
  return isAfter ? nearest.nextElementSibling : nearest;
}

function fallbackIcon(shortcut) {
  const div = document.createElement('div');
  div.className = 'icon-fallback';
  if (shortcut.color) div.style.background = shortcut.color;
  div.textContent = initials(shortcut.name);
  return div;
}

function renderManageList(shortcuts) {
  manageListEl.innerHTML = '';
  if (shortcuts.length === 0) {
    manageListEl.innerHTML = '<p class="muted">Nenhum atalho cadastrado.</p>';
    return;
  }

  const sorted = [...shortcuts].sort((a, b) =>
    a.category.localeCompare(b.category) || a.order - b.order);

  for (const s of sorted) {
    const row = document.createElement('div');
    row.className = 'manage-row';

    const info = document.createElement('div');
    info.className = 'info';
    info.innerHTML = `<div class="name">${escapeHtml(s.name)}</div>
      <div class="meta">${escapeHtml(s.category)} · ${escapeHtml(s.url)}</div>`;

    const actions = document.createElement('div');
    actions.className = 'actions';

    const upBtn = actionButton('↑', () => reorder(s.id, 'up'));
    const downBtn = actionButton('↓', () => reorder(s.id, 'down'));
    const editBtn = actionButton('✎', () => fillForm(s));
    const delBtn = actionButton('🗑', () => removeShortcut(s.id), true);

    actions.append(upBtn, downBtn, editBtn, delBtn);
    row.append(info, actions);
    manageListEl.appendChild(row);
  }
}

function actionButton(label, onClick, danger) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `btn btn-icon ${danger ? 'btn-danger' : ''}`;
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

async function reorder(id, direction) {
  await api(`/api/shortcuts/${id}/reorder`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ direction }),
  });
  loadShortcuts();
}

async function removeShortcut(id) {
  if (!confirm('Remover este atalho?')) return;
  await api(`/api/shortcuts/${id}`, { method: 'DELETE' });
  loadShortcuts();
}

function fillForm(shortcut) {
  fieldId.value = shortcut.id;
  fieldName.value = shortcut.name;
  fieldCategory.value = shortcut.category;
  fieldUrl.value = shortcut.url;
  fieldColor.value = shortcut.color || '#3b82f6';
  fieldPort.value = shortcut.port || '';
  fieldIconType.value = shortcut.icon?.type || 'none';
  fieldIconValue.value = shortcut.icon?.type === 'upload' ? '' : (shortcut.icon?.value || '');
  updateIconFieldVisibility();
  modal.hidden = false;
}

function clearForm() {
  form.reset();
  fieldId.value = '';
  fieldColor.value = '#3b82f6';
  updateIconFieldVisibility();
  formError.hidden = true;
}

function updateIconFieldVisibility() {
  const type = fieldIconType.value;
  iconValueWrap.hidden = type === 'none' || type === 'upload';
  iconUploadWrap.hidden = type !== 'upload';
}

fieldIconType.addEventListener('change', updateIconFieldVisibility);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  formError.hidden = true;

  try {
    let icon = { type: fieldIconType.value, value: fieldIconValue.value.trim() };

    if (fieldIconType.value === 'upload') {
      const file = fieldIconUpload.files[0];
      if (file) {
        const fd = new FormData();
        fd.append('icon', file);
        icon = await api('/api/shortcuts/icon', { method: 'POST', body: fd });
      } else if (!fieldId.value) {
        throw new Error('Selecione um arquivo de ícone.');
      } else {
        icon = undefined; // mantém ícone atual na edição, se nenhum novo arquivo foi escolhido
      }
    }

    const payload = {
      name: fieldName.value.trim(),
      url: fieldUrl.value.trim(),
      category: fieldCategory.value.trim(),
      color: fieldColor.value,
      port: fieldPort.value ? Number(fieldPort.value) : null,
    };
    if (icon) payload.icon = icon;

    if (fieldId.value) {
      await api(`/api/shortcuts/${fieldId.value}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } else {
      await api('/api/shortcuts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    }

    clearForm();
    loadShortcuts();
  } catch (err) {
    formError.textContent = err.message;
    formError.hidden = false;
  }
});

// ---- Backup / Restore ----

document.getElementById('btn-export-backup').addEventListener('click', async () => {
  try {
    const res = await fetch('/api/shortcuts/backup');
    if (!res.ok) throw new Error(`Erro ${res.status}`);
    const blob = await res.blob();

    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/);
    const filename = match ? match[1] : 'homelab-dashboard-backup.json';

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    alert(`Erro ao exportar backup: ${err.message}`);
  }
});

document.getElementById('field-restore-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (!confirm('Restaurar este backup vai substituir todos os atalhos atuais. Deseja continuar?')) {
    e.target.value = '';
    return;
  }

  try {
    const text = await file.text();
    const data = JSON.parse(text);
    await api('/api/shortcuts/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    loadShortcuts();
    alert('Backup restaurado com sucesso.');
  } catch (err) {
    alert(`Erro ao restaurar backup: ${err.message}`);
  } finally {
    e.target.value = '';
  }
});

document.getElementById('btn-clear-form').addEventListener('click', clearForm);
document.getElementById('btn-open-settings').addEventListener('click', () => { modal.hidden = false; });
document.getElementById('btn-close-settings').addEventListener('click', () => { modal.hidden = true; clearForm(); });
modal.addEventListener('click', (e) => { if (e.target === modal) { modal.hidden = true; clearForm(); } });

// ---- Containers Docker ----

async function loadContainers() {
  containersStatusEl.textContent = 'Consultando o Docker…';
  try {
    const { containers, checkedAt } = await api('/api/containers');
    renderContainers(containers);
    containersStatusEl.textContent = `${containers.length} container(s) ativo(s) · atualizado às ${new Date(checkedAt).toLocaleTimeString('pt-BR')}`;
  } catch (err) {
    containersListEl.innerHTML = '';
    containersStatusEl.textContent = err.message;
  }
}

function renderContainers(containers) {
  containersListEl.innerHTML = '';
  for (const c of containers) {
    const card = document.createElement('div');
    card.className = 'container-card';

    let ports;
    if (c.ports.length) {
      ports = c.ports.map((p) => `<span>${p.publicPort}→${p.privatePort}/${p.type}</span>`).join('');
    } else if (c.hostNetworkPort) {
      ports = `<span>rede host · porta ${c.hostNetworkPort} (manual)</span>`;
    } else {
      ports = '<span class="muted">sem portas publicadas</span>';
    }

    card.innerHTML = `<div class="name">${escapeHtml(c.name)}</div>
      <div class="image">${escapeHtml(c.image)}</div>
      <div class="ports">${ports}</div>`;
    containersListEl.appendChild(card);
  }
}

document.getElementById('btn-refresh-containers').addEventListener('click', loadContainers);

// ---- Boot ----

async function boot() {
  loadShortcuts();
  loadContainers();

  try {
    const { scanIntervalMinutes } = await api('/api/settings');
    if (scanIntervalMinutes > 0) {
      setInterval(loadContainers, scanIntervalMinutes * 60 * 1000);
    }
  } catch {
    // segue sem scan periódico se /api/settings falhar
  }
}

boot();
