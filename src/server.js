'use strict';
require('dotenv').config();
process.env.TZ = process.env.TZ || 'America/Caracas';

const path = require('path');
const express = require('express');
const cron = require('node-cron');
const { getLatest, getHistory, forceRefresh, manualUpdate, dailyJob } = require('./api');
const { refresh } = require('./job');
const { isAdmin, verifyAdminPassword } = require('./auth');

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// El servidor local ya consulta en segundo plano, así que /api/latest no espera al BCV.
app.get('/api/latest', async (_req, res) => {
  try { res.json(await getLatest({ autoRefresh: false })); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/history', async (req, res) => {
  try { res.json(await getHistory(req.query)); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/refresh', async (_req, res) => {
  try { res.json({ ok: true, ...(await forceRefresh()) }); }
  catch (e) { res.status(502).json({ ok: false, error: e.message }); }
});

app.post('/api/admin-update', async (req, res) => {
  const body = req.body || {};
  if (!verifyAdminPassword(req, body.password)) {
    return res.status(401).json({ ok: false, error: 'Contraseña de administrador incorrecta.' });
  }
  if (body.verifyOnly) return res.json({ ok: true });
  try { res.json(await manualUpdate(body)); }
  catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});

app.post('/api/notify-now', async (req, res) => {
  if (!isAdmin(req)) return res.status(401).json({ ok: false, error: 'Clave de administrador incorrecta.' });
  try { res.json(await dailyJob()); }
  catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

async function background() {
  try {
    const r = await refresh();
    if (r.bcvError) console.warn('[refresh] BCV no respondió, se usó el respaldo:', r.bcvError);
  } catch (e) { console.error('[refresh]', e.message); }
}

if (require.main === module) {
  const every = Math.max(5, Number(process.env.FETCH_EVERY_MINUTES || 60));
  setInterval(background, every * 60 * 1000);
  background();

  const DAILY_CRON = process.env.DAILY_CRON || '0 9 * * 1-5';
  if (cron.validate(DAILY_CRON)) {
    cron.schedule(DAILY_CRON, async () => {
      try {
        const r = await dailyJob();
        console.log('[daily]', JSON.stringify({ results: r.results, fetchError: r.fetchError }));
      } catch (e) { console.error('[daily]', e.message); }
    }, { timezone: process.env.TZ });
    console.log(`[daily] Envío programado: "${DAILY_CRON}" (${process.env.TZ})`);
  } else {
    console.error(`[daily] DAILY_CRON inválido: "${DAILY_CRON}"`);
  }

  app.listen(PORT, () => console.log(`Monitor BCV Pro en http://localhost:${PORT}`));
}

app.app = app;
module.exports = app;
