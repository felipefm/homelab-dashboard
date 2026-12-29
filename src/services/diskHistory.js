const fsp = require('fs').promises;
const path = require('path');
const { CONFIG_PATH } = require('./configStore');
const metrics = require('./metricsService');

const HISTORY_PATH = path.join(path.dirname(CONFIG_PATH), 'disk-history.json');
const MAX_DAYS = 365;
const INTERVAL_MS = 60 * 60 * 1000;

async function list() {
  try {
    const days = JSON.parse(await fsp.readFile(HISTORY_PATH, 'utf-8'));
    return Array.isArray(days) ? days : [];
  } catch {
    return [];
  }
}

function localDate(now) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Um ponto por dia; as leituras seguintes do mesmo dia atualizam o ponto.
async function record(now = new Date()) {
  const disks = await metrics.readDisks();
  if (!disks.length) return;
  const date = localDate(now);
  const days = (await list()).filter((d) => d.date !== date);
  days.push({
    date,
    disks: Object.fromEntries(disks.map((d) => [d.name, { used: d.used, percent: Number(d.percent.toFixed(2)) }])),
  });
  const tmp = `${HISTORY_PATH}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(days.slice(-MAX_DAYS)));
  await fsp.rename(tmp, HISTORY_PATH);
}

function start() {
  const run = () => record().catch((err) => console.error('Histórico de disco:', err.message));
  run();
  setInterval(run, INTERVAL_MS).unref();
}

module.exports = { list, record, start };
