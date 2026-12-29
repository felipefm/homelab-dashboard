const Docker = require('dockerode');

function buildDockerOptions() {
  const socket = process.env.DOCKER_SOCKET_PATH
    || process.env.DOCKER_SOCKET
    || '/var/run/docker.sock';

  if (socket.startsWith('tcp://') || socket.startsWith('http://')) {
    const url = new URL(socket);
    return { host: url.hostname, port: Number(url.port) || 2375 };
  }

  return { socketPath: socket };
}

const docker = new Docker(buildDockerOptions());

function formatPorts(ports) {
  return (ports || [])
    .filter((p) => p.PublicPort)
    .map((p) => ({
      privatePort: p.PrivatePort,
      publicPort: p.PublicPort,
      type: p.Type,
      ip: p.IP,
    }));
}

function healthOf(status) {
  const match = /\((healthy|unhealthy|health: starting)\)/.exec(status || '');
  return match ? match[1].replace('health: ', '') : null;
}

// Containers parados não trazem portas nem política de restart na listagem;
// o inspect devolve as portas configuradas, para casar com o atalho.
async function stoppedDetails(id) {
  try {
    const { HostConfig } = await docker.getContainer(id).inspect();
    const ports = Object.entries(HostConfig.PortBindings || {}).flatMap(([key, binds]) => {
      const [privatePort, type] = key.split('/');
      return (binds || [])
        .filter((b) => Number(b.HostPort))
        .map((b) => ({
          privatePort: Number(privatePort), publicPort: Number(b.HostPort), type, ip: b.HostIp,
        }));
    });
    return { ports, restartPolicy: HostConfig.RestartPolicy?.Name || 'no' };
  } catch {
    return {}; // removido entre a listagem e o inspect
  }
}

async function listContainers() {
  const containers = await docker.listContainers({ all: true });
  const mapped = await Promise.all(containers
    .map(async (c) => ({
      id: c.Id.substring(0, 12),
      name: (c.Names[0] || '').replace(/^\//, ''),
      image: c.Image,
      state: c.State,
      status: c.Status,
      ports: formatPorts(c.Ports),
      networkMode: c.HostConfig?.NetworkMode || null,
      health: healthOf(c.Status),
      project: c.Labels?.['com.docker.compose.project'] || null,
      ...(c.State === 'running' ? {} : await stoppedDetails(c.Id)),
    })));
  return mapped.sort((a, b) => a.name.localeCompare(b.name));
}

// Memória em uso por container, na mesma conta do "docker stats" (sem o cache de arquivos).
async function containersMemory() {
  const pending = await docker.listContainers();
  const result = [];
  const worker = async () => {
    for (let c = pending.shift(); c; c = pending.shift()) {
      try {
        const stats = await docker.getContainer(c.Id).stats({ stream: false, 'one-shot': true });
        const { usage = 0, stats: detail = {} } = stats.memory_stats || {};
        const cache = detail.inactive_file ?? detail.total_inactive_file ?? 0;
        result.push({ name: c.Names[0].replace(/^\//, ''), memory: Math.max(0, usage - cache) });
      } catch {
        // parou entre a listagem e a leitura
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker)); // poucas por vez, para não pesar no servidor
  return result.sort((a, b) => b.memory - a.memory);
}

async function systemName() {
  return (await docker.info()).OperatingSystem;
}

module.exports = { docker, listContainers, containersMemory, systemName };
