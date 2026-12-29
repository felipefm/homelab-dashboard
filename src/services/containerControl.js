const os = require('os');
const { docker } = require('./dockerService');

const MAX_LINES = 1000;
const MAX_CHARS = 1024 * 1024;
const restarting = new Set();

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

// O nome vai parar no caminho da API do Docker: só aceita o formato que o Docker usa.
async function find(name) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)) throw httpError(400, 'Nome de container inválido.');
  const container = docker.getContainer(name);
  try {
    return { container, info: await container.inspect() };
  } catch (err) {
    throw err.statusCode === 404 ? httpError(404, 'Container não encontrado.') : err;
  }
}

// Sem TTY, o Docker intercala stdout e stderr em blocos com cabeçalho de 8 bytes.
function demux(buffer) {
  const parts = [];
  for (let at = 0; at + 8 <= buffer.length;) {
    const size = buffer.readUInt32BE(at + 4);
    parts.push(buffer.subarray(at + 8, at + 8 + size));
    at += 8 + size;
  }
  return Buffer.concat(parts);
}

function clean(text) {
  return text
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '') // cores do terminal
    .replace(/\r\n/g, '\n')
    .replace(/[^\n]*\r(?=[^\n])/g, '') // barras de progresso: fica só o último estado
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
}

async function logs(name, lines) {
  const { container, info } = await find(name);
  const tail = Math.min(MAX_LINES, Math.max(1, Math.trunc(Number(lines)) || 200));
  let raw;
  try {
    raw = await container.logs({ stdout: true, stderr: true, tail });
  } catch (err) {
    // Drivers como "none" e "syslog" não permitem leitura.
    if (/logging driver|does not support reading/i.test(err.message)) {
      throw httpError(422, 'Este container não guarda logs que o Docker consiga ler.');
    }
    throw err;
  }
  const text = clean((info.Config.Tty ? raw : demux(raw)).toString('utf-8'));
  return { name, text: text.slice(-MAX_CHARS), truncated: text.length > MAX_CHARS };
}

async function restart(name) {
  const { container, info } = await find(name);
  if (info.Id.startsWith(os.hostname())) {
    throw httpError(409, 'O painel não pode reiniciar a si mesmo.');
  }
  if (restarting.has(info.Id)) throw httpError(409, 'Este container já está sendo reiniciado.');
  restarting.add(info.Id);
  console.log(`Reinício pedido pelo painel: ${name}`);
  try {
    await container.restart(); // respeita o tempo de parada configurado no container
  } finally {
    restarting.delete(info.Id);
  }
}

module.exports = { logs, restart, demux, clean };
