const express = require('express');
const path = require('path');
const store = require('./services/configStore');
const shortcutsRouter = require('./routes/shortcuts');
const dockerRouter = require('./routes/docker');
const metricsRouter = require('./routes/metrics');
const diskHistory = require('./services/diskHistory');

const app = express();
const PORT = process.env.PORT || 3000;
const SCAN_INTERVAL_MINUTES = Number(process.env.SCAN_INTERVAL_MINUTES || 0);

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/icons', express.static(path.join(path.dirname(store.CONFIG_PATH), 'icons')));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/settings', (req, res) => {
  res.json({ scanIntervalMinutes: SCAN_INTERVAL_MINUTES });
});

app.use('/api/shortcuts', shortcutsRouter);
app.use('/api/metrics', metricsRouter);
app.use('/api', dockerRouter);

diskHistory.start();

app.listen(PORT, () => {
  console.log(`homelab-dashboard ouvindo na porta ${PORT}`);
  console.log(`Config: ${store.CONFIG_PATH}`);
  console.log(SCAN_INTERVAL_MINUTES > 0
    ? `Scan automático de containers a cada ${SCAN_INTERVAL_MINUTES} minuto(s) (client-side).`
    : 'Scan automático de containers desativado (SCAN_INTERVAL_MINUTES=0).');
});
