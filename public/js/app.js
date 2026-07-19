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

      grid.appendChild(card);
    }

    group.appendChild(grid);
    shortcutsGroupsEl.appendChild(group);
  }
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

    const ports = c.ports.length
      ? c.ports.map((p) => `<span>${p.publicPort}→${p.privatePort}/${p.type}</span>`).join('')
      : '<span class="muted">sem portas publicadas</span>';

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
