const net = require('net');

const LOCAL_SUFFIXES = ['localhost', 'local', 'lan', 'home', 'internal', 'home.arpa', 'ts.net'];
const ALLOWED = (process.env.ALLOWED_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);

// Como o painel não tem login, um site malicioso poderia apontar o próprio
// domínio para o IP do servidor (DNS rebinding) e usar o navegador de alguém da
// rede. Por isso logs e reinício só respondem por IP ou por nome de rede local.
function isLocalHost(hostname) {
  const host = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return net.isIP(host) > 0
    || (host !== '' && !host.includes('.'))
    || LOCAL_SUFFIXES.some((suffix) => host.endsWith(`.${suffix}`))
    || ALLOWED.includes(host);
}

function requireLocalHost(req, res, next) {
  if (isLocalHost(req.hostname)) return next();
  res.status(403).json({ error: 'Logs e reinício só funcionam pelo endereço da rede local.' });
}

module.exports = { isLocalHost, requireLocalHost };
