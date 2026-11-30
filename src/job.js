'use strict';
const { fetchRates } = require('./scraper');
const store = require('./store');
const { notifyAll } = require('./notify');
const { estimateCreditIndicators } = require('./seed');

/** Consulta el BCV (con respaldo DolarApi) y guarda en el histórico. */
async function refresh(opts) {
  const reading = await fetchRates(opts);

  // Si BCV devolvió la serie oficial histórica de IDI, actualiza esas fechas en el histórico
  if (Array.isArray(reading.idiSeries) && reading.idiSeries.length) {
    for (const item of reading.idiSeries.slice(-30)) {
      await store.upsert({
        fechaValor: item.date,
        fetchedAt: reading.fetchedAt,
        usd: item.usd,
        idi: item.idi,
        uvc: item.uvc,
        sources: { usd: 'bcv', idi: 'bcv', uvc: 'bcv' },
      });
    }
  }

  // Si el BCV no respondió para UVC/IDI pero tenemos USD en tiempo real y no hay dato oficial/manual previo, estima respaldo
  const rows = await store.load();
  const last = rows[rows.length - 1];
  const prevWasFallback = !last || !last.sources || (last.sources.idi === 'respaldo' && last.sources.uvc === 'respaldo');
  if (prevWasFallback && (reading.idi == null || reading.uvc == null) && reading.usd != null) {
    const est = estimateCreditIndicators(reading.usd);
    if (reading.idi == null && est.idi != null) {
      reading.idi = est.idi;
      reading.sources = { ...(reading.sources || {}), idi: 'respaldo' };
    }
    if (reading.uvc == null && est.uvc != null) {
      reading.uvc = est.uvc;
      reading.sources = { ...(reading.sources || {}), uvc: 'respaldo' };
    }
  }

  await store.upsert(reading);
  return { latest: await store.latestWithChange(), bcvError: reading.bcvError || null };
}

/** Tarea diaria: actualiza (si todo falla, usa el último dato guardado) y envía. */
async function dailyJob({ notify = true, ...opts } = {}) {
  let summary, fetchError = null;
  try {
    const r = await refresh(opts);
    summary = r.latest;
    fetchError = r.bcvError;
  } catch (e) {
    fetchError = e.message;
    summary = await store.latestWithChange();
  }
  if (!summary) throw new Error(`Sin datos para enviar. ${fetchError || ''}`.trim());
  const results = notify ? await notifyAll(summary) : {};
  return { summary, fetchError, results };
}

module.exports = { refresh, dailyJob };
