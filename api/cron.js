// Ejecutado por Vercel Cron (ver vercel.json). Consulta las tasas, guarda el histórico y envía el resumen.
const { dailyJob } = require('../src/api');
const { isCron } = require('../src/auth');

module.exports = async (req, res) => {
  if (!isCron(req)) {
    console.warn('[cron] Petición rechazada: falta o no coincide CRON_SECRET');
    return res.status(401).json({ error: 'No autorizado' });
  }
  const t0 = Date.now();
  try {
    // Tiempos cortos para no superar el límite de 60 s de la función (si el BCV tarda, se usa el respaldo)
    const r = await dailyJob({ bcvTimeoutMs: 8000, bcvRetries: 1 });
    console.log('[cron]', JSON.stringify({ ms: Date.now() - t0, date: r.summary.date, fetchError: r.fetchError, results: r.results }));
    res.status(200).json(r);
  } catch (e) {
    console.error('[cron]', Date.now() - t0, 'ms', e.message);
    res.status(500).json({ error: e.message });
  }
};
