// Ejecutado por Vercel Cron (ver vercel.json). Consulta las tasas, guarda el histórico y envía el resumen.
const { dailyJob } = require('../src/api');
const { isCron } = require('../src/auth');
module.exports = async (req, res) => {
  if (!isCron(req)) return res.status(401).json({ error: 'No autorizado' });
  try {
    const r = await dailyJob({ bcvTimeoutMs: 15000, bcvRetries: 2 });
    console.log('[cron]', JSON.stringify({ date: r.summary.date, fetchError: r.fetchError, results: r.results }));
    res.status(200).json(r);
  } catch (e) {
    console.error('[cron]', e.message);
    res.status(500).json({ error: e.message });
  }
};
