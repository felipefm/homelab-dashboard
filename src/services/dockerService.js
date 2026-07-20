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

async function listContainers() {
  const containers = await docker.listContainers({ all: false });
  return containers
    .map((c) => ({
      id: c.Id.substring(0, 12),
      name: (c.Names[0] || '').replace(/^\//, ''),
      image: c.Image,
      state: c.State,
      status: c.Status,
      ports: formatPorts(c.Ports),
      networkMode: c.HostConfig?.NetworkMode || null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { listContainers };
