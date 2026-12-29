const $ = (id) => document.getElementById(id);

const groupsEl = $('shortcuts-groups');
const searchEl = $('search');
const detailsEl = $('details');
const modal = $('settings-modal');
const toastEl = $('toast');

let shortcuts = [];
let categoryOrder = [];
let containers = null; // null = Docker ainda não consultado ou indisponível
let checkedAt = null;
let hiddenContainers = [];
let metrics = null;
let serverHost = location.hostname;
const brokenIcons = new Set();

async function api(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Erro ${res.status}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

// ---- Estado dos containers ----

const STATES = {
  down: { label: 'Parado', color: 'var(--crit)', shape: '<circle cx="8" cy="8" r="7" fill="var(--crit)"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' },
  warn: { label: 'Com problema', color: 'var(--warn)', shape: '<path d="M8 1l7.5 14H.5z" fill="var(--warn)"/><path d="M8 6v4M8 12.6v.1" stroke="#111" stroke-width="1.8" stroke-linecap="round"/>' },
  up: { label: 'No ar, sem healthcheck', color: 'var(--ok)', shape: '<circle cx="8" cy="8" r="5.5" fill="none" stroke="var(--ok)" stroke-width="3"/>' },
  missing: { label: 'Container não encontrado', color: 'var(--off)', shape: '<circle cx="8" cy="8" r="6" fill="none" stroke="var(--off)" stroke-width="2" stroke-dasharray="3 2.3"/>' },
  healthy: { label: 'Saudável', color: 'var(--ok)', shape: '<circle cx="8" cy="8" r="7" fill="var(--ok)"/><path d="M5 8.2l2 2 4-4.4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' },
};
const SEVERITY = ['down', 'warn', 'up', 'healthy'];

function stateOf(c) {
  if (c.state === 'restarting') return 'warn';
  if (c.state !== 'running') return 'down';
  if (c.health === 'unhealthy') return 'warn';
  return c.health === 'healthy' ? 'healthy' : 'up';
}

function stateLabel(c) {
  if (c.state === 'restarting') return 'Reiniciando';
  if (c.state === 'paused') return 'Pausado';
  if (c.state === 'running' && c.health === 'unhealthy') return 'Healthcheck falhando';
  if (c.state === 'running' && c.health === 'starting') return 'Iniciando';
  return STATES[stateOf(c)].label;
}

// Parado de propósito (sem política de restart) não vira alerta.
function needsAttention(c) {
  const state = stateOf(c);
  return state === 'warn' || (state === 'down' && Boolean(c.restartPolicy) && c.restartPolicy !== 'no');
}

function stateIcon(state) {
  return `<svg class="st" viewBox="0 0 16 16" role="img" aria-label="${STATES[state].label}"><title>${STATES[state].label}</title>${STATES[state].shape}</svg>`;
}

const LEGEND = {
  healthy: 'No ar e respondendo ao teste de saúde',
  up: 'No ar, sem teste de saúde configurado',
  warn: 'Reiniciando ou falhando no teste de saúde',
  down: 'Parado',
  missing: 'Container não encontrado',
};

function renderLegend() {
  $('legend').innerHTML = Object.entries(LEGEND)
    .map(([state, text]) => `<li>${stateIcon(state)}${text}</li>`).join('');
}

const UNITS = {
  second: ['segundo', 'segundos'], minute: ['minuto', 'minutos'], hour: ['hora', 'horas'],
  day: ['dia', 'dias'], week: ['semana', 'semanas'], month: ['mês', 'meses'], year: ['ano', 'anos'],
};

// "Up 4 weeks (healthy)" -> "4 semanas"; "Exited (1) 3 days ago" -> "3 dias"
function duration(status) {
  const match = /(\d+|an?) (second|minute|hour|day|week|month|year)s?/i.exec((status || '').replace(/\(.*?\)/g, ''));
  if (!match) return '';
  const n = Number(match[1]) || 1;
  return `${n} ${UNITS[match[2].toLowerCase()][n === 1 ? 0 : 1]}`;
}

function publicPorts(c) {
  const ports = [...new Set(c.ports.map((p) => p.publicPort))];
  return ports.length || !c.hostNetworkPort ? ports : [c.hostNetworkPort];
}

// ---- Atalho <-> container ----

function parseUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

function internalPort(shortcut) {
  const url = parseUrl(shortcut.url);
  if (!url) return null;
  const host = url.hostname;
  const isLocal = [serverHost, location.hostname, 'localhost', '127.0.0.1'].includes(host);
  return isLocal ? Number(url.port || (url.protocol === 'https:' ? 443 : 80)) : null;
}

// Página web mais provável entre as portas publicadas (só TCP).
function webPort(c) {
  const tcp = c.ports.filter((p) => p.type === 'tcp');
  const best = tcp.find((p) => [80, 443, 8080, 3000, 8000].includes(p.privatePort))
    || [...tcp].sort((a, b) => a.publicPort - b.publicPort)[0];
  return best?.publicPort || c.hostNetworkPort || null;
}

function webUrl(c, port) {
  const secure = c.ports.some((p) => p.publicPort === port && [443, 8443].includes(p.privatePort));
  return `${secure ? 'https' : 'http'}://${serverHost}:${port}/`;
}

// URL do atalho; se o container vinculado mudou de porta, acompanha a nova.
function currentUrl(s) {
  const c = s.container && containers?.find((x) => x.name === s.container);
  const port = internalPort(s);
  if (!c || !port || !webPort(c) || publicPorts(c).includes(port)) return s.url;
  const url = new URL(s.url);
  url.port = webPort(c);
  return url.href;
}

const visibleShortcuts = () => shortcuts.filter((s) => !s.hidden);

// O container salvo no atalho não existe mais no Docker.
const isMissing = (s) => Boolean(containers && s.container && !containers.some((c) => c.name === s.container));

// Liga cada atalho ao container que publica a porta dele e, em seguida, aos demais
// containers do mesmo projeto compose (ex.: Immich + Postgres + Redis).
function linkContainers() {
  const byShortcut = new Map(shortcuts.map((s) => [s.id, []]));
  const owner = new Map();
  if (!containers) return { byShortcut, owner };

  for (const s of shortcuts) {
    const port = internalPort(s);
    const main = s.container
      ? containers.find((c) => c.name === s.container)
      : port && containers.find((c) => publicPorts(c).includes(port));
    if (!main) continue;
    byShortcut.get(s.id).push(main);
    if (!owner.has(main.id)) owner.set(main.id, s);
  }
  for (const s of shortcuts) {
    const [main] = byShortcut.get(s.id);
    if (!main?.project) continue;
    for (const c of containers) {
      if (c.project !== main.project || owner.has(c.id)) continue;
      byShortcut.get(s.id).push(c);
      owner.set(c.id, s);
    }
  }
  return { byShortcut, owner };
}

// Containers com porta que ainda não têm card nem foram ocultados.
function newContainers() {
  const main = new Set([...linkContainers().byShortcut.values()].map(([c]) => c?.name));
  return (containers || []).filter((c) => !c.self && !main.has(c.name)
    && !hiddenContainers.includes(c.name) && c.state === 'running');
}

// Só o container principal decide se o card está fora do ar; um auxiliar com
// problema aparece como aviso.
function cardState(list) {
  if (!list.length) return null;
  const main = stateOf(list[0]);
  return main !== 'down' && list.some(needsAttention) ? 'warn' : main;
}

// ---- Renderização ----

function iconUrl(icon, color) {
  if (!icon || icon.type === 'none' || !icon.value) return null;
  if (icon.type === 'simple-icons') {
    const hex = color ? color.replace('#', '') : '';
    return `https://cdn.simpleicons.org/${icon.value}${hex ? '/' + hex : ''}`;
  }
  return icon.value;
}

function iconHtml(s) {
  const url = iconUrl(s.icon, s.color);
  if (url && !brokenIcons.has(url)) return `<div class="icon"><img src="${escapeHtml(url)}" alt="" draggable="false"></div>`;
  const color = /^#[0-9a-f]{6}$/i.test(s.color || '') ? s.color : '#3b82f6';
  const n = parseInt(color.slice(1), 16);
  const luma = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return `<div class="icon" style="background:${color};color:${luma > 140 ? '#10151d' : '#fff'}">${escapeHtml((s.name || '?').trim().slice(0, 2).toUpperCase())}</div>`;
}

function subtitle(s, list) {
  if (isMissing(s)) return `${stateIcon('missing')}Não encontrado`;
  const state = cardState(list);
  if (!state) {
    const url = parseUrl(s.url);
    const port = internalPort(s);
    return `<span class="host">${escapeHtml(port ? `Porta ${port}` : url?.hostname || '')}</span>`;
  }
  const text = state === 'warn' || state === 'down'
    ? (stateOf(list[0]) === 'warn' || state === 'down' ? stateLabel(list[0]) : 'Auxiliar com problema')
    : duration(list[0].status) || 'No ar';
  return stateIcon(state) + escapeHtml(text);
}

function tileHtml(s, list, { family = false, draggable = false } = {}) {
  const state = cardState(list);
  const bad = state === 'warn' || state === 'down';
  const url = parseUrl(currentUrl(s));
  return `<div class="tile ${bad ? 'bad' : ''}" ${bad ? `style="--state:${STATES[state].color}"` : ''} data-id="${escapeHtml(s.id)}" ${draggable ? 'draggable="true"' : ''}>
    <a ${url ? `href="${escapeHtml(url.href)}"` : ''} target="_blank" rel="noopener noreferrer" draggable="false">${iconHtml(s)}<strong>${escapeHtml(s.name)}</strong><div class="sub">${subtitle(s, list)}</div></a>
    ${family ? '' : `<button type="button" class="more" data-details="${escapeHtml(s.id)}" aria-label="Detalhes de ${escapeHtml(s.name)}">⋯</button>`}
  </div>`;
}

function containerHtml(c) {
  const ports = publicPorts(c)
    .map((p) => `<a href="${webUrl(c, p)}" target="_blank" rel="noopener noreferrer">${p}</a>`).join(', ');
  const time = duration(c.status);
  return `<div class="container">${stateIcon(stateOf(c))}<div>${escapeHtml(c.name)}
    <small>${escapeHtml(stateLabel(c))}${time ? `, há ${time}` : ''}</small>
    <small>${ports ? `Porta ${ports}` : 'Sem porta publicada'}</small>
    <small>${escapeHtml(c.image.replace(/@sha256:.*/, ''))}</small>
    <div class="container-actions">${actButton('logs', c.name, 'Logs')}${c.self ? '' : actButton('ask-restart', c.name, c.state === 'running' ? 'Reiniciar' : 'Iniciar')}</div></div></div>`;
}

// Só troca o HTML quando algo mudou, para não piscar ícones nem perder o foco.
function setHtml(el, html) {
  if (el.renderedHtml === html) return;
  el.innerHTML = html;
  el.renderedHtml = html;
}

function sortedCategories() {
  const rank = (c) => (categoryOrder.includes(c) ? categoryOrder.indexOf(c) : Infinity);
  return [...new Set(visibleShortcuts().map((s) => s.category))]
    .sort((a, b) => (rank(a) === rank(b) ? a.localeCompare(b, 'pt-BR') : rank(a) - rank(b)));
}

const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function render() {
  if (document.querySelector('.tile.dragging')) return;
  const { byShortcut, owner } = linkContainers();
  const query = fold(searchEl.value.trim());

  const attention = (containers || []).filter(needsAttention)
    .sort((a, b) => SEVERITY.indexOf(stateOf(a)) - SEVERITY.indexOf(stateOf(b)));
  const missing = visibleShortcuts().filter(isMissing);
  const metricHtml = metricAlerts();
  $('alerts').hidden = !metricHtml && attention.length + missing.length === 0;
  setHtml($('alerts'), metricHtml + attention.map((c) => {
    const s = owner.get(c.id);
    return `<div class="alert">${stateIcon(stateOf(c))}<p><b>${escapeHtml(s ? s.name : c.name)}</b>
      <span>${escapeHtml(`${s ? `${c.name}: ` : ''}${stateLabel(c).toLowerCase()}`)}</span></p>
      <button type="button" class="btn" ${s ? `data-details="${escapeHtml(s.id)}"` : `data-container="${escapeHtml(c.id)}"`} aria-label="Detalhes de ${escapeHtml(c.name)}">Detalhes</button></div>`;
  }).join('') + missing.map((s) => `<div class="alert">${stateIcon('missing')}<p><b>${escapeHtml(s.name)}</b>
      <span>container ${escapeHtml(s.container)} não encontrado</span></p>
      <button type="button" class="btn" data-details="${escapeHtml(s.id)}" aria-label="Detalhes de ${escapeHtml(s.name)}">Detalhes</button></div>`).join(''));

  const fresh = newContainers().filter(webPort);
  const hiddenCount = hiddenItems().length;
  $('news').hidden = !fresh.length && !hiddenCount;
  setHtml($('news'), fresh.length
    ? `<p><b>${fresh.length === 1 ? '1 container novo' : `${fresh.length} containers novos`}</b>
      <span>${escapeHtml(fresh.slice(0, 3).map((c) => suggestName(c.name)).join(', '))}${fresh.length > 3 ? ` e mais ${fresh.length - 3}` : ''}</span></p>
      <button type="button" class="btn btn-primary" data-act="review">Revisar</button>`
    : `<p><span>Nenhum container novo. ${hiddenCount === 1 ? '1 oculto' : `${hiddenCount} ocultos`}.</span></p>
      <button type="button" class="btn" data-act="review">Ver ocultos</button>`);

  const groups = sortedCategories().map((category) => {
    const all = visibleShortcuts().filter((s) => s.category === category);
    const visible = all.filter((s) => !query || fold(
      [s.name, currentUrl(s), s.category, ...byShortcut.get(s.id).map((c) => c.name)].join(' '),
    ).includes(query));
    if (!visible.length) return '';
    const bad = all.filter((s) => ['warn', 'down'].includes(cardState(byShortcut.get(s.id)))).length;
    return `<section data-category="${escapeHtml(category)}"><h2>${escapeHtml(category)}<span>${bad ? `${bad} com problema` : all.length}</span></h2>
      <div class="tiles">${visible.map((s) => tileHtml(s, byShortcut.get(s.id), { draggable: !query })).join('')}</div></section>`;
  }).join('');
  setHtml(groupsEl, groups);
  $('shortcuts-empty').hidden = Boolean(groups);
  $('shortcuts-empty').textContent = query
    ? 'Nenhum atalho encontrado. Tente o nome, a porta ou o container.'
    : 'Nenhum atalho cadastrado ainda. Clique em "Adicionar link" para criar o primeiro.';

  const family = visibleShortcuts().filter((s) => s.family)
    .sort((a, b) => sortedCategories().indexOf(a.category) - sortedCategories().indexOf(b.category));
  setHtml($('family-tiles'), family.map((s) => tileHtml(s, byShortcut.get(s.id), { family: true })).join(''));
  $('family-empty').hidden = family.length > 0;

  const listed = (containers || []).filter((c) => !query || fold(`${c.name} ${c.image} ${publicPorts(c).join(' ')}`).includes(query));
  $('containers-section').hidden = !containers;
  $('containers-count').textContent = listed.length;
  setHtml($('containers-list'), listed.map(containerHtml).join(''));

  if (containers) {
    const running = containers.filter((c) => c.state === 'running').length;
    $('containers-status').innerHTML = `<b>${running} de ${containers.length}</b> containers no ar. Atualizado às ${new Date(checkedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }
}

// Ícone externo que não carrega vira iniciais.
document.addEventListener('error', (e) => {
  if (e.target.tagName !== 'IMG' || !e.target.closest('.icon')) return;
  brokenIcons.add(e.target.getAttribute('src'));
  render();
}, true);

// ---- Carregamento ----

async function loadShortcuts() {
  try {
    const data = await api('/api/shortcuts');
    shortcuts = data.shortcuts;
    categoryOrder = data.categoryOrder || [];
    render();
    renderManageList();
  } catch (err) {
    $('shortcuts-empty').hidden = false;
    $('shortcuts-empty').textContent = `Não foi possível carregar os atalhos: ${err.message}`;
  }
}

async function loadContainers() {
  try {
    ({ containers, checkedAt, hiddenContainers, serverHost } = await api('/api/containers'));
    render();
  } catch (err) {
    containers = null;
    render();
    $('containers-status').textContent = `${err.message} Os atalhos continuam funcionando, sem status.`;
  }
}

// A porta manual (Plex) vem do atalho, por isso os dois são recarregados juntos.
const refresh = () => Promise.all([loadShortcuts(), loadContainers()]);

$('btn-refresh-containers').addEventListener('click', async (e) => {
  e.target.disabled = true;
  await refresh();
  e.target.disabled = false;
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - new Date(checkedAt || 0) > 60000) refresh();
});

// ---- Telas e busca ----

function showView() {
  const name = location.hash.slice(1);
  const view = ['sistema', 'familia'].includes(name) ? name : 'servicos';
  for (const id of ['servicos', 'sistema', 'familia']) $(`view-${id}`).hidden = view !== id;
  $('metrics-slot-' + (view === 'sistema' ? 'sistema' : 'servicos')).append($('metrics'));
  if (view === 'sistema') loadSystem();
  document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === view));
}

document.querySelector('nav').addEventListener('click', (e) => {
  if (e.target.dataset.view) location.hash = e.target.dataset.view;
});
window.addEventListener('hashchange', showView);

searchEl.addEventListener('input', () => {
  if (['#familia', '#sistema'].includes(location.hash)) location.hash = 'servicos';
  render();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || document.querySelector('dialog[open]')) return;
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  e.preventDefault();
  searchEl.focus();
});

// ---- Painel lateral ----

function openDrawer(title, body) {
  toastEl.hidden = true;
  document.body.append(toastEl);
  detailsEl.classList.remove('wide');
  detailsEl.innerHTML = `<div class="modal-header"><h2 id="details-title">${escapeHtml(title)}</h2>
    <button type="button" class="btn" data-act="close">Fechar</button></div>${body}`;
  if (!detailsEl.open) detailsEl.showModal();
  detailsEl.scrollTop = 0;
}

const actButton = (act, id, text, cls = '') => `<button type="button" class="btn ${cls}" data-act="${act}" data-id="${escapeHtml(id)}">${text}</button>`;

function openDetails(s) {
  const list = linkContainers().byShortcut.get(s.id);
  const linked = Boolean(s.container);
  const url = currentUrl(s);
  openDrawer(s.name, `${isMissing(s) ? `<div class="container">${stateIcon('missing')}<div>${escapeHtml(s.container)}
      <small>Este container não existe mais no Docker. Se ele não vai voltar, remova o card.</small></div></div>` : ''}
    ${list.map(containerHtml).join('')}
    <div class="container"><div><small>Endereço</small>${escapeHtml(url)}</div></div>
    <div class="form-actions">${actButton('edit', s.id, 'Editar', 'btn-primary')}
      ${parseUrl(url) ? `<a class="btn" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Abrir</a>` : ''}
      ${linked && !isMissing(s) ? actButton('hide-card', s.id, 'Ocultar') : actButton('remove', s.id, 'Remover', 'btn-danger')}</div>
    <div class="form-actions">${actButton('move-up', s.id, 'Mover para antes')}${actButton('move-down', s.id, 'Mover para depois')}</div>`);
}

detailsEl.addEventListener('click', (e) => {
  const outside = e.target === detailsEl && e.clientX < detailsEl.getBoundingClientRect().left;
  if (outside && !$('shortcut-form')) detailsEl.close(); // com formulário aberto, não perder o que foi digitado
});

// ---- Aviso com desfazer ----

let toastTimer;
function toast(message, undo) {
  clearTimeout(toastTimer);
  (document.querySelector('dialog[open]') || document.body).append(toastEl); // visível por cima do diálogo
  toastEl.innerHTML = `<span>${escapeHtml(message)}</span>${undo ? '<button type="button" class="btn">Desfazer</button>' : ''}`;
  toastEl.hidden = false;
  if (undo) {
    toastEl.querySelector('button').onclick = async () => {
      toastEl.hidden = true;
      try {
        await undo();
      } catch (err) {
        toast(`Não foi possível desfazer: ${err.message}`);
      }
      await refresh();
      if (detailsEl.open && $('review')) openReview();
    };
  }
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 8000);
}
for (const dialog of [detailsEl, modal]) dialog.addEventListener('close', () => document.body.append(toastEl));

const send = (method, path, body) => api(path, {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
const setHidden = (name, hidden) => send('PUT', `/api/containers/${encodeURIComponent(name)}/hidden`, { hidden });

// ---- Containers novos e ocultos ----

// "big-bear-filebrowser" -> "Filebrowser"
function suggestName(name) {
  const words = name.replace(/^big-bear-/, '').split(/[-_]+/).filter(Boolean);
  return words.map((w) => (/^(api|ui|db)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
}

const KNOWN = [
  ['Mídia', /jellyfin|plex|emby|navidrome|metube|sonarr|radarr|lidarr|bazarr|jellyseerr|overseerr|tautulli|swingmusic|audiobookshelf/],
  ['Arquivos e fotos', /immich|photoprism|syncthing|filebrowser|nextcloud|paperless|linkding|duplicati/],
  ['Infra', /portainer|datasette|adminer|pgadmin|grafana|prometheus|uptime|traefik|nginx|adguard|pihole|dozzle|rsshub|n8n/],
];

// Mesma categoria de um card do mesmo projeto compose; senão, pela imagem conhecida.
function suggestCategory(c) {
  const { owner } = linkContainers();
  const sibling = containers.find((x) => x.project && x.project === c.project && owner.has(x.id));
  if (sibling) return owner.get(sibling.id).category;
  const known = KNOWN.find(([, pattern]) => pattern.test(`${c.image} ${c.name}`.toLowerCase()))?.[0];
  const categories = sortedCategories();
  if (categories.includes(known)) return known;
  return categories.includes('Projetos') ? 'Projetos' : categories[0] || 'Geral';
}

function hiddenItems() {
  return [
    ...shortcuts.filter((s) => s.hidden).map((s) => ({ act: 'show-card', id: s.id, name: s.name, note: s.container || s.url })),
    ...hiddenContainers.map((name) => {
      const c = containers?.find((x) => x.name === name);
      return { act: 'show-container', id: name, name: suggestName(name), note: c ? name : `${name} (não encontrado)` };
    }),
  ];
}

const categoryOptions = (selected) => [...new Set([...sortedCategories(), selected])]
  .map((c) => `<option value="${escapeHtml(c)}" ${c === selected ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');

function openReview() {
  const all = newContainers();
  const fresh = all.filter(webPort);
  const hostNetwork = all.filter((c) => !webPort(c) && c.networkMode === 'host');
  const hidden = hiddenItems();
  openDrawer('Containers novos', `<div id="review">
    <p class="muted">${fresh.length
    ? 'Escolha a categoria e adicione. Ocultar só tira daqui: o container continua monitorado.'
    : 'Tudo revisado. Quando você subir um container com porta, ele aparece aqui.'}</p>
    ${fresh.map((c) => `<div class="found"><div>${escapeHtml(suggestName(c.name))}<small>${escapeHtml(c.name)}, porta ${webPort(c)}</small></div>
      <select aria-label="Categoria de ${escapeHtml(c.name)}">${categoryOptions(suggestCategory(c))}</select>
      <div class="form-actions">${actButton('add', c.name, 'Adicionar', 'btn-primary')}${actButton('customize', c.name, 'Personalizar')}${actButton('hide-container', c.name, 'Ocultar')}</div></div>`).join('')}
    ${hostNetwork.length ? `<h3>Rede do host</h3><p class="muted">O Docker não informa a porta destes. Adicione só se tiverem uma página para abrir.</p>
      ${hostNetwork.map((c) => `<div class="hidden-row"><div>${escapeHtml(suggestName(c.name))}<small>${escapeHtml(c.name)}</small></div>${actButton('customize', c.name, 'Informar porta')}${actButton('hide-container', c.name, 'Ocultar')}</div>`).join('')}` : ''}
    ${hidden.length ? `<h3>Ocultos</h3>${hidden.map((h) => `<div class="hidden-row"><div>${escapeHtml(h.name)}<small>${escapeHtml(h.note)}</small></div>${actButton(h.act, h.id, 'Mostrar')}</div>`).join('')}` : ''}
  </div>`);
}

function draftFrom(c, category = suggestCategory(c)) {
  const port = webPort(c);
  return {
    name: suggestName(c.name), category, container: c.name, color: '#3b82f6',
    url: port ? webUrl(c, port) : '', icon: { type: 'none', value: '' }, family: false,
  };
}

// ---- Ações ----

const ACTIONS = {
  close: (btn) => btn.closest('dialog').close(),
  new: () => openForm(),
  review: openReview,
  edit: (btn, s) => { modal.close(); openForm(s); },
  customize: (btn, s, c) => openForm(draftFrom(c)),

  async add(btn, s, c) {
    const created = await send('POST', '/api/shortcuts', draftFrom(c, btn.closest('.found').querySelector('select').value));
    await refresh();
    openReview();
    toast(`${created.name} adicionado em ${created.category}`, () => api(`/api/shortcuts/${created.id}`, { method: 'DELETE' }));
  },
  async 'hide-container'(btn, s, c) {
    await setHidden(c.name, true);
    await refresh();
    openReview();
    toast(`${suggestName(c.name)} ocultado`, () => setHidden(c.name, false));
  },
  async 'show-container'(btn) {
    const name = btn.dataset.id;
    await setHidden(name, false);
    await refresh();
    openReview();
    toast(`${suggestName(name)} voltou para os novos`, () => setHidden(name, true));
  },
  async 'hide-card'(btn, s) {
    await send('PUT', `/api/shortcuts/${s.id}`, { hidden: true });
    detailsEl.close();
    await refresh();
    toast(`${s.name} ocultado`, () => send('PUT', `/api/shortcuts/${s.id}`, { hidden: false }));
  },
  async 'show-card'(btn, s) {
    await send('PUT', `/api/shortcuts/${s.id}`, { hidden: false });
    await refresh();
    openReview();
    toast(`${s.name} voltou para ${s.category}`);
  },
  async remove(btn, s) {
    const before = await api('/api/shortcuts/backup');
    await api(`/api/shortcuts/${s.id}`, { method: 'DELETE' });
    detailsEl.close();
    await refresh();
    toast(`${s.name} removido`, () => send('POST', '/api/shortcuts/restore', before));
  },
  logs: (btn) => openLogs(btn.dataset.id),
  back: (btn) => showContainer(btn.dataset.id),
  'ask-restart': (btn, s, c) => openRestart(c),
  restart: (btn, s, c) => restartContainer(btn, c),
  'move-up': (btn, s) => move(s, 'up'),
  'move-down': (btn, s) => move(s, 'down'),
};

async function move(s, direction) {
  const siblings = visibleShortcuts().filter((x) => x.category === s.category);
  const edge = direction === 'up' ? siblings[0] : siblings[siblings.length - 1];
  if (edge.id === s.id) {
    toast(direction === 'up' ? 'Já é o primeiro da categoria' : 'Já é o último da categoria');
    return;
  }
  await send('POST', `/api/shortcuts/${s.id}/reorder`, { direction });
  await loadShortcuts();
  toast(`${s.name} movido`);
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-details], [data-container], [data-act]');
  if (!btn) return;
  if (btn.dataset.container) {
    const c = containers?.find((x) => x.id === btn.dataset.container);
    if (c) openDrawer(c.name, containerHtml(c));
    return;
  }
  const s = shortcuts.find((x) => x.id === (btn.dataset.details || btn.dataset.id));
  if (btn.dataset.details) {
    if (s) openDetails(s);
    return;
  }
  const c = containers?.find((x) => x.name === btn.dataset.id);
  btn.disabled = true; // evita clique duplo durante o envio
  try {
    await ACTIONS[btn.dataset.act](btn, s, c);
  } catch (err) {
    toast(`Não deu certo: ${err.message}`);
  }
  btn.disabled = false;
});

// ---- Arrastar para reordenar ou trocar de categoria ----

groupsEl.addEventListener('dragstart', (e) => {
  const tile = e.target.closest('.tile[draggable="true"]');
  if (!tile) return;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', '');
  dropped = false;
  tile.classList.add('dragging');
});

groupsEl.addEventListener('dragover', (e) => {
  const grid = e.target.closest('[data-category]')?.querySelector('.tiles');
  const dragging = groupsEl.querySelector('.dragging');
  if (!grid || !dragging) return;
  e.preventDefault();
  const next = cardAfterPoint(grid, e.clientX, e.clientY);
  if (next !== dragging) grid.insertBefore(dragging, next);
});

let dropped = false;
groupsEl.addEventListener('drop', (e) => {
  if (!e.target.closest('[data-category]') || !groupsEl.querySelector('.dragging')) return;
  e.preventDefault();
  dropped = true;
});

groupsEl.addEventListener('dragend', async (e) => {
  const tile = e.target.closest('.tile');
  if (!tile) return;
  tile.classList.remove('dragging');
  groupsEl.renderedHtml = null; // o DOM foi reordenado à mão
  if (!dropped) { render(); return; }
  const section = tile.closest('[data-category]');
  try {
    await api('/api/shortcuts/reorder-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: section.dataset.category,
        orderedIds: [...section.querySelectorAll('.tile')].map((t) => t.dataset.id),
      }),
    });
  } catch (err) {
    alert(`Não foi possível salvar a ordem: ${err.message}`);
  }
  await loadShortcuts();
});

function cardAfterPoint(grid, x, y) {
  const cards = [...grid.querySelectorAll('.tile:not(.dragging)')];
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

// ---- Formulário de card ----

const ICON_TYPES = {
  none: 'Iniciais do nome', url: 'URL de imagem', 'simple-icons': 'Simple Icons (nome)', upload: 'Enviar arquivo',
};

function normalizeUrl(value) {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  const url = parseUrl(/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[^/]+:\d/.test(text) ? text : `https://${text}`);
  return url && url.hostname ? url.href : null;
}

// Sem argumento: novo link. Com `id`: edição. Sem `id`, mas com `container`: card de container novo.
function openForm(s = { name: '', url: '', category: 'Fora', color: '#3b82f6', icon: { type: 'none', value: '' } }) {
  const editing = Boolean(s.id);
  const container = s.container && containers?.find((c) => c.name === s.container);
  const url = parseUrl(editing ? currentUrl(s) : s.url);
  const hostNetwork = Boolean(container && container.networkMode === 'host');
  const ports = container && !hostNetwork ? [...new Set(container.ports.filter((p) => p.type === 'tcp').map((p) => p.publicPort))] : [];
  const port = url ? Number(url.port) || (url.protocol === 'https:' ? 443 : 80) : '';
  const icon = s.icon || { type: 'none', value: '' };
  const submit = editing ? 'Salvar' : container ? 'Adicionar card' : 'Adicionar link';

  let address;
  if (!container) {
    address = `<div class="form-row"><label>URL<input id="field-url" inputmode="url" autocomplete="off" value="${escapeHtml(s.url)}" placeholder="https://exemplo.com"></label></div>`;
  } else if (hostNetwork) {
    address = `<div class="form-row"><label>Porta<input id="field-port" type="number" min="1" max="65535" value="${port}"></label></div>
      <p class="muted">${escapeHtml(container.name)} usa a rede do host, então o Docker não informa a porta.</p><br>`;
  } else if (ports.length > 1) {
    address = `<div class="form-row"><label>Porta detectada<select id="field-port">${ports.map((p) => `<option ${p === port ? 'selected' : ''}>${p}</option>`).join('')}</select></label></div>`;
  } else {
    address = `<div class="fixed"><small>Endereço detectado</small>${escapeHtml(`${url.hostname}:${port}`)}</div>`;
  }

  openDrawer(editing ? `Editar ${s.name}` : container ? 'Adicionar card' : 'Adicionar link', `<form id="shortcut-form" novalidate>
    ${address}
    <div class="form-row"><label>Nome<input id="field-name" autocomplete="off" value="${escapeHtml(s.name)}"></label></div>
    <div class="form-row"><label>Categoria<select id="field-category">${categoryOptions(s.category)}<option value="">Nova categoria…</option></select></label></div>
    <div class="form-row" id="new-category-wrap" hidden><label>Nome da nova categoria<input id="field-new-category" autocomplete="off"></label></div>
    <details class="more-options"><summary>Mais opções</summary>
      <div class="form-row">
        <label>Ícone<select id="field-icon-type">${Object.entries(ICON_TYPES).map(([k, v]) => `<option value="${k}" ${k === icon.type ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Cor<input id="field-color" type="color" value="${escapeHtml(s.color || '#3b82f6')}"></label>
      </div>
      <div class="form-row" id="icon-value-wrap"><label><span id="icon-value-label"></span><input id="field-icon-value" autocomplete="off" value="${escapeHtml(icon.type === 'upload' ? '' : icon.value)}"></label></div>
      <div class="form-row" id="icon-upload-wrap"><label>Arquivo (até 2 MB)<input id="field-icon-upload" type="file" accept="image/*"></label></div>
      ${container ? `<div class="form-row"><label>Página de abertura<input id="field-path" autocomplete="off" value="${escapeHtml(url ? (url.pathname + url.search + url.hash).replace(/^\/$/, '') : '')}" placeholder="/photos"></label></div>` : ''}
      <label class="check"><input id="field-family" type="checkbox" ${s.family ? 'checked' : ''}> Mostrar na tela Família</label>
    </details>
    <p id="form-error" class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button type="submit" class="btn btn-primary">${submit}</button><button type="button" class="btn" data-act="close">Cancelar</button></div>
  </form>`);

  const updateIconFields = () => {
    const type = $('field-icon-type').value;
    $('icon-value-wrap').hidden = type !== 'url' && type !== 'simple-icons';
    $('icon-upload-wrap').hidden = type !== 'upload';
    $('icon-value-label').textContent = type === 'url' ? 'URL da imagem' : 'Nome no simpleicons.org (ex.: jellyfin)';
  };
  $('field-icon-type').addEventListener('change', () => {
    $('field-icon-value').value = '';
    updateIconFields();
  });
  updateIconFields();

  $('field-category').addEventListener('change', (e) => {
    $('new-category-wrap').hidden = e.target.value !== '';
    if (!e.target.value) $('field-new-category').focus();
  });

  // Sugere o nome pelo endereço até a pessoa digitar um.
  let suggest = !s.name;
  $('field-name').addEventListener('input', () => { suggest = false; });
  $('field-url')?.addEventListener('input', (e) => {
    const host = suggest && parseUrl(normalizeUrl(e.target.value))?.hostname.replace(/^www\./, '');
    if (host) $('field-name').value = /^[\d.]+$/.test(host) ? '' : host[0].toUpperCase() + host.split('.')[0].slice(1);
  });
  ($('field-url') || $('field-name')).focus();

  $('shortcut-form').addEventListener('submit', (e) => {
    e.preventDefault();
    saveForm(s, { editing, container, hostNetwork, url });
  });
}

async function saveForm(s, { editing, container, hostNetwork, url }) {
  const fail = (message, field) => {
    $('form-error').textContent = message;
    $('form-error').hidden = false;
    const more = field?.closest('details');
    if (more) more.open = true;
    field?.focus();
  };
  const submit = $('shortcut-form').querySelector('[type="submit"]');

  const payload = {
    name: $('field-name').value.trim(),
    category: $('field-category').value || $('field-new-category').value.trim(),
    color: $('field-color').value,
    family: $('field-family').checked,
  };
  if (container) {
    const port = Number($('field-port')?.value || url?.port || (url?.protocol === 'https:' ? 443 : 80));
    if (!Number.isInteger(port) || port < 1 || port > 65535 || (hostNetwork && !$('field-port').value)) {
      fail('Informe uma porta entre 1 e 65535.', $('field-port'));
      return;
    }
    const path = $('field-path').value.trim();
    const base = hostNetwork
      ? `${url?.protocol || 'http:'}//${url?.hostname || serverHost}:${port}/`
      : webUrl(container, port);
    payload.url = new URL(path && !/^[/#?]/.test(path) ? `/${path}` : path, base).href;
    payload.container = container.name;
    if (hostNetwork) payload.port = port;
  } else {
    payload.url = normalizeUrl($('field-url').value);
    if (!payload.url) { fail('Informe uma URL válida, como https://exemplo.com.', $('field-url')); return; }
  }
  if (!payload.name) { fail('Informe um nome para o card.', $('field-name')); return; }
  if (!payload.category) { fail('Informe o nome da nova categoria.', $('field-new-category')); return; }
  payload.category = sortedCategories().find((c) => fold(c) === fold(payload.category)) || payload.category;

  const type = $('field-icon-type').value;
  const value = $('field-icon-value').value.trim();
  const file = $('field-icon-upload').files[0];
  if ((type === 'url' && !parseUrl(value) && !value.startsWith('/')) || (type === 'simple-icons' && !value)) {
    fail(type === 'url' ? 'Informe a URL da imagem.' : 'Informe o nome do ícone.', $('field-icon-value'));
    return;
  }
  if (type === 'upload' && !file && s.icon?.type !== 'upload') { fail('Escolha um arquivo de imagem.', $('field-icon-upload')); return; }

  submit.disabled = true;
  try {
    if (type !== 'upload') payload.icon = type === 'none' ? { type, value: '' } : { type, value: type === 'simple-icons' ? value.toLowerCase() : value };
    else if (file) {
      const data = new FormData();
      data.append('icon', file);
      payload.icon = await api('/api/shortcuts/icon', { method: 'POST', body: data });
    }
    const before = await api('/api/shortcuts/backup');
    if (editing) await send('PUT', `/api/shortcuts/${s.id}`, payload);
    else await send('POST', '/api/shortcuts', payload);
    detailsEl.close();
    if (location.hash && !editing) location.hash = 'servicos';
    await refresh();
    toast(editing ? `${payload.name} salvo` : `${payload.name} adicionado em ${payload.category}`,
      () => send('POST', '/api/shortcuts/restore', before));
  } catch (err) {
    submit.disabled = false;
    if ($('form-error')) fail(err.message); else toast(err.message);
  }
}

// ---- Gerenciar (lista e backup) ----

function renderManageList() {
  const sorted = sortedCategories().flatMap((c) => visibleShortcuts().filter((s) => s.category === c));
  $('manage-list').innerHTML = sorted.map((s) => `<div class="manage-row">
    <div class="info">${escapeHtml(s.name)}<small>${escapeHtml(s.category)}, ${escapeHtml(currentUrl(s))}</small></div>
    <div class="actions">${actButton('edit', s.id, 'Editar')}${s.container && !isMissing(s) ? actButton('hide-card', s.id, 'Ocultar') : actButton('remove', s.id, 'Remover', 'btn-danger')}</div>
  </div>`).join('') || '<p class="muted">Nenhum atalho cadastrado.</p>';
}

$('btn-open-settings').addEventListener('click', () => { renderManageList(); modal.showModal(); });
$('btn-close-settings').addEventListener('click', () => modal.close());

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
    await refresh();
    alert('Backup restaurado com sucesso.');
  } catch (err) {
    alert(`Erro ao restaurar backup: ${err.message}`);
  } finally {
    e.target.value = '';
  }
});

document.getElementById('btn-import-backup').addEventListener('click', () => document.getElementById('field-restore-file').click());

// ---- Logs e reinício ----

function showContainer(name) {
  const c = containers?.find((x) => x.name === name);
  const s = c && linkContainers().owner.get(c.id);
  if (s) openDetails(s);
  else if (c) openDrawer(c.name, containerHtml(c));
  else detailsEl.close();
}

function openLogs(name) {
  openDrawer(`Logs: ${name}`, `<div class="log-bar">${actButton('back', name, 'Voltar')}
      <label>Linhas <select id="log-lines"><option>200</option><option>500</option><option>1000</option></select></label>
      <button type="button" class="btn" id="log-refresh">Atualizar</button></div>
    <p id="log-status" class="muted" role="status"></p>
    <pre id="log-text" class="log" tabindex="0" aria-label="Logs de ${escapeHtml(name)}"></pre>`);
  detailsEl.classList.add('wide');
  const text = $('log-text');
  const status = $('log-status');
  const load = async () => {
    $('log-refresh').disabled = true;
    status.textContent = 'Lendo os logs…';
    try {
      const log = await api(`/api/containers/${encodeURIComponent(name)}/logs?lines=${$('log-lines').value}`);
      if (!text.isConnected) return; // a gaveta já mostra outra coisa
      text.textContent = log.text;
      text.hidden = !log.text.trim();
      const time = new Date().toLocaleTimeString('pt-BR');
      status.textContent = text.hidden ? 'Este container ainda não escreveu nenhum log.'
        : `Mais recentes no fim. Lido às ${time}${log.truncated ? '. O começo foi cortado por ser muito longo' : ''}.`;
      text.scrollTop = text.scrollHeight;
    } catch (err) {
      if (!text.isConnected) return;
      text.hidden = !text.textContent;
      status.textContent = `Não foi possível ler os logs: ${err.message}`;
    }
    $('log-refresh').disabled = false;
  };
  $('log-refresh').onclick = load;
  $('log-lines').onchange = load;
  load();
}

function openRestart(c) {
  const running = c.state === 'running';
  const owner = linkContainers().owner.get(c.id);
  openDrawer(`${running ? 'Reiniciar' : 'Iniciar'} ${c.name}?`, `<p>${running
    ? `${owner ? `<b>${escapeHtml(owner.name)}</b> pode ficar` : 'Ele fica'} fora do ar até o container voltar. O que estiver em andamento nele é interrompido.`
    : 'O container está parado e vai ser ligado.'}</p>
    <div class="form-actions">${actButton('restart', c.name, running ? 'Reiniciar agora' : 'Iniciar agora', running ? 'btn-danger' : 'btn-primary')}
      ${actButton('back', c.name, 'Cancelar')}</div>`);
}

async function restartContainer(btn, c) {
  const verb = c.state === 'running' ? 'reiniciado' : 'iniciado';
  btn.textContent = c.state === 'running' ? 'Reiniciando…' : 'Iniciando…';
  try {
    await send('POST', `/api/containers/${encodeURIComponent(c.name)}/restart`, { confirm: c.name });
    await new Promise((resolve) => { setTimeout(resolve, 3000); }); // tempo para uma falha logo na partida aparecer
  } catch (err) {
    btn.textContent = 'Tentar de novo';
    throw err;
  } finally {
    await refresh();
  }
  const now = containers?.find((x) => x.name === c.name);
  if (btn.isConnected && detailsEl.open) showContainer(c.name);
  const ok = now && ['up', 'healthy'].includes(stateOf(now));
  toast(ok ? `${c.name} ${verb}` : `${c.name} foi ${verb}, mas ${now ? `está assim: ${stateLabel(now).toLowerCase()}` : 'não foi possível conferir o estado'}. Veja os logs.`);
}

// ---- Métricas do servidor ----

const LIMITS = {
  cpu: null, // picos de CPU são normais
  memory: { warn: 90, down: 95 },
  temperature: { warn: 85, down: 95 },
  disk: { warn: 90, down: 95 },
};

function levelOf(kind, value) {
  const limit = LIMITS[kind];
  if (!limit || value < limit.warn) return null;
  return value >= limit.down ? 'down' : 'warn';
}

const decimal = (n, digits = 1) => n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
// Mesma base (1024) do df -h e do free -h.
function bytes(n) {
  const gb = n / 1024 ** 3;
  return gb < 1 ? `${Math.round(n / 1024 ** 2)} MB` : `${decimal(gb, gb < 100 ? 1 : 0)} GB`;
}

function readings() {
  if (!metrics) return [];
  const { cpu, memory, temperature, disks } = metrics;
  return [
    cpu && { kind: 'cpu', label: 'CPU', value: `${Math.round(cpu.percent)}%`, note: 'em uso', percent: cpu.percent },
    memory && { kind: 'memory', label: 'Memória', value: bytes(memory.used), note: `de ${bytes(memory.total)}`, percent: memory.percent },
    ...disks.map((d) => ({
      kind: 'disk', label: `Disco: ${d.name}`, value: bytes(d.free), note: `livres, ${Math.round(d.percent)}% usado`, percent: d.percent,
      alert: `${Math.round(d.percent)}% cheio, restam ${bytes(d.free)}`,
    })),
    temperature && { kind: 'temperature', label: 'Temperatura', value: `${Math.round(temperature.celsius)} °C`, note: 'CPU', percent: temperature.celsius },
  ].filter(Boolean).map((r) => ({ ...r, level: levelOf(r.kind, r.percent) }));
}

function metricAlerts() {
  return readings().filter((r) => r.level).map((r) => `<div class="alert">${stateIcon(r.level)}<p><b>${escapeHtml(r.label)}</b>
    <span>${escapeHtml(r.alert || `${r.value} ${r.note}`)}</span></p><a class="btn" href="#sistema">Ver sistema</a></div>`).join('');
}

function renderMetrics() {
  const list = readings();
  $('metrics').hidden = !list.length;
  $('metrics').innerHTML = list.map((r) => `<div class="metric" ${r.level ? `style="--fill:${STATES[r.level].color}"` : ''}>
    <small>${escapeHtml(r.label)}</small><b>${escapeHtml(r.value)}</b> <span>${escapeHtml(r.note)}</span>
    <div class="meter"><i style="width:${Math.min(100, r.percent)}%"></i></div></div>`).join('');

  $('metrics-error').hidden = Boolean(metrics);
  const machine = metrics?.machine;
  const days = Math.floor((machine?.uptimeSeconds || 0) / 86400);
  const facts = metrics ? [
    ['Processador', machine?.cpu?.replace(/\((R|TM)\)/g, '')],
    ['Núcleos', machine?.cores && `${machine.cores} núcleos, ${machine.threads} threads`],
    ['Sistema', machine?.os],
    ['Kernel', machine?.kernel],
    ['Ligado há', machine?.uptimeSeconds && (days ? `${days} ${days === 1 ? 'dia' : 'dias'}` : 'menos de 1 dia')],
    ...metrics.disks.map((d) => [`Disco: ${d.name}`, `${bytes(d.used)} usados, ${bytes(d.free)} livres`]),
  ].filter(([, value]) => value) : [];
  setHtml($('machine'), facts.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join(''));
}

async function loadMetrics() {
  try {
    metrics = await api('/api/metrics');
  } catch {
    metrics = null; // some da tela em vez de mostrar número velho
  }
  renderMetrics();
  render();
}

// Soma a memória dos containers de cada card (Immich + Postgres + Redis...).
function memoryByService(list) {
  const { owner } = linkContainers();
  const totals = new Map();
  for (const item of list) {
    const c = containers?.find((x) => x.name === item.name);
    const name = (c && owner.get(c.id)?.name) || suggestName(item.name);
    totals.set(name, (totals.get(name) || 0) + item.memory);
  }
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  const rest = sorted.slice(10);
  return rest.length ? [...sorted.slice(0, 10), [`Outros ${rest.length}`, rest.reduce((sum, [, v]) => sum + v, 0)]] : sorted;
}

async function loadSystem() {
  const [memory, history] = await Promise.allSettled([api('/api/metrics/containers'), api('/api/metrics/disks/history')]);
  if (memory.status === 'fulfilled') {
    const rows = memoryByService(memory.value.containers);
    const max = Math.max(...rows.map(([, v]) => v), 1);
    setHtml($('memory-bars'), rows.map(([name, v]) => `<div class="bar-row"><span>${escapeHtml(name)}</span>
      <div><i style="width:${(100 * v) / max}%"></i></div><span>${bytes(v)}</span></div>`).join(''));
  } else {
    setHtml($('memory-bars'), `<p class="muted">${escapeHtml(memory.reason.message)}</p>`);
  }
  renderHistory(history.status === 'fulfilled' ? history.value.days.slice(-90) : []);
}

const dayLabel = (date) => date.split('-').reverse().slice(0, 2).join('/');

// Um gráfico por disco, sempre de 0 a 100%.
function renderHistory(days) {
  const names = [...new Set(days.flatMap((d) => Object.keys(d.disks)))];
  if (days.length < 2) {
    setHtml($('disk-history'), `<p class="muted">${days.length
      ? `O registro começou em ${dayLabel(days[0].date)}. O gráfico aparece a partir do segundo dia.`
      : 'Ainda não há registro de uso dos discos.'}</p>`);
    return;
  }
  const W = 560; const H = 170; const left = 40; const right = 548; const top = 12; const bottom = 138;
  const time = (date) => new Date(`${date}T12:00`).getTime();
  const first = time(days[0].date); const span = time(days[days.length - 1].date) - first;
  const y = (p) => bottom - (p / 100) * (bottom - top);
  setHtml($('disk-history'), names.map((name) => {
    const points = days.filter((d) => d.disks[name]).map((d) => ({
      x: left + ((time(d.date) - first) / span) * (right - left), y: y(d.disks[name].percent),
      text: `${dayLabel(d.date)}: ${Math.round(d.disks[name].percent)}%, ${bytes(d.disks[name].used)}`,
    }));
    const last = points[points.length - 1];
    return `<figure class="chart" data-points="${escapeHtml(JSON.stringify(points))}"><figcaption>${escapeHtml(name)} <span></span></figcaption>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Uso do disco ${escapeHtml(name)}, de ${escapeHtml(points[0].text)} a ${escapeHtml(last.text)}">
      ${[0, 50, 100].map((p) => `<path class="grid" d="M${left} ${y(p)}H${right}"/><text x="${left - 6}" y="${y(p) + 4}" text-anchor="end">${p}%</text>`).join('')}
      <text x="${left}" y="${H - 8}">${dayLabel(days[0].date)}</text><text x="${right}" y="${H - 8}" text-anchor="end">${dayLabel(days[days.length - 1].date)}</text>
      <path class="line" d="M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}"/>
      <path class="cursor"/><circle r="4.5"/></svg></figure>`;
  }).join(''));
  $('disk-history').querySelectorAll('.chart').forEach((chart) => {
    const points = JSON.parse(chart.dataset.points);
    const select = (p) => {
      chart.querySelector('.cursor').setAttribute('d', `M${p.x} ${top}V${bottom}`);
      chart.querySelector('circle').setAttribute('cx', p.x);
      chart.querySelector('circle').setAttribute('cy', p.y);
      chart.querySelector('figcaption span').textContent = p.text;
    };
    const svg = chart.querySelector('svg');
    svg.onpointermove = (e) => {
      const box = svg.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * W;
      select(points.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best)));
    };
    svg.onpointerleave = () => select(points[points.length - 1]);
    select(points[points.length - 1]);
  });
}

setInterval(() => { if (!document.hidden) loadMetrics(); }, 10000);
setInterval(() => { if (!document.hidden && location.hash === '#sistema') loadSystem(); }, 60000);

// ---- Boot ----

async function boot() {
  renderLegend();
  showView();
  loadMetrics();
  await refresh();
  if (location.hash === '#sistema') loadSystem(); // agora com os nomes dos cards

  try {
    const { scanIntervalMinutes } = await api('/api/settings');
    if (scanIntervalMinutes > 0) {
      setInterval(() => { if (!document.hidden) refresh(); }, scanIntervalMinutes * 60 * 1000);
    }
  } catch {
    // segue sem atualização periódica se /api/settings falhar
  }
}

boot();
