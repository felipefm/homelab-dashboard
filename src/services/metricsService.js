const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');

// Métricas do host lidas de dentro do container, sem privilégio extra: /proc e
// /sys mostram CPU, memória e sensores do host, e o statfs de um bind mount
// devolve o disco do host onde ele está.
//
// Formato: "Nome=caminho no container", separados por vírgula.
const DISKS = (process.env.METRICS_DISKS || 'Sistema=/etc/localtime,Dados=/app/config')
  .split(',')
  .map((item) => item.split('=').map((part) => part.trim()))
  .filter(([name, target]) => name && target);

const CPU_SENSORS = ['coretemp', 'k10temp', 'zenpower', 'cpu_thermal'];
const CPU_SAMPLE_MS = 500;

const read = (file) => fsp.readFile(file, 'utf-8');
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function cpuTimes() {
  const [line] = (await read('/proc/stat')).split('\n');
  const values = line.trim().split(/\s+/).slice(1, 9).map(Number); // até "steal"; guest já está em user
  return { idle: values[3] + values[4], total: values.reduce((sum, v) => sum + v, 0) };
}

async function readCpu() {
  const before = await cpuTimes();
  await sleep(CPU_SAMPLE_MS);
  const after = await cpuTimes();
  const total = after.total - before.total;
  return total > 0 ? { percent: 100 * (1 - (after.idle - before.idle) / total) } : null;
}

async function readMemory() {
  const info = await read('/proc/meminfo');
  const bytes = (key) => Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(info)[1]) * 1024;
  const total = bytes('MemTotal');
  const used = total - bytes('MemAvailable');
  return { total, used, percent: (100 * used) / total };
}

async function readTemperature() {
  const base = '/sys/class/hwmon';
  for (const dir of await fsp.readdir(base)) {
    const name = (await read(path.join(base, dir, 'name')).catch(() => '')).trim();
    if (!CPU_SENSORS.includes(name)) continue;
    const files = (await fsp.readdir(path.join(base, dir))).filter((f) => /^temp\d+_input$/.test(f));
    const values = await Promise.all(files.map((f) => read(path.join(base, dir, f)).then(Number).catch(() => NaN)));
    const valid = values.filter((v) => v > 0);
    if (valid.length) return { celsius: Math.max(...valid) / 1000 };
  }
  return null;
}

async function readDisks() {
  const seen = new Set();
  const disks = [];
  for (const [name, target] of DISKS) {
    try {
      const { dev } = await fsp.stat(target);
      if (seen.has(dev)) continue; // dois caminhos no mesmo disco
      seen.add(dev);
      const s = await fsp.statfs(target);
      const used = (s.blocks - s.bfree) * s.bsize;
      const free = s.bavail * s.bsize;
      // Mesma conta do df: ignora o espaço reservado ao root.
      disks.push({ name, total: s.blocks * s.bsize, used, free, percent: (100 * used) / (used + free) });
    } catch {
      // caminho não montado neste ambiente
    }
  }
  return disks;
}

async function readMachine() {
  const info = await read('/proc/cpuinfo');
  const field = (key) => new RegExp(`^${key}\\s*:\\s*(.+)$`, 'm').exec(info)?.[1] || null;
  return {
    cpu: field('model name'),
    cores: Number(field('cpu cores')) || null,
    threads: os.cpus().length,
    kernel: os.release(),
    uptimeSeconds: os.uptime(),
  };
}

// Uma métrica indisponível vira null e não derruba as outras.
async function readHost() {
  const [cpu, memory, temperature, disks, machine] = await Promise.all(
    [readCpu(), readMemory(), readTemperature(), readDisks(), readMachine()]
      .map((reading) => reading.catch(() => null)),
  );
  return { cpu, memory, temperature, disks: disks || [], machine };
}

module.exports = { readHost, readDisks };
