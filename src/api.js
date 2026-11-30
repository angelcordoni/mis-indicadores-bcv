'use strict';
/** Lógica compartida de la API (servidor local y funciones de Vercel). */
const store = require('./store');
const { refresh, dailyJob } = require('./job');
const { getSeedHistory } = require('./seed');

const STALE_MS = Number(process.env.AUTO_REFRESH_MINUTES || 30) * 60 * 1000;
// En Vercel el BCV suele no responder: se le da poco tiempo y se pasa al respaldo.
const FAST = process.env.VERCEL ? { bcvTimeoutMs: 6000, bcvRetries: 1 } : {};

async function loadWithSeed() {
  let rows = await store.load();
  if (!rows.length) {
    const seed = getSeedHistory();
    for (const r of seed) {
      await store.upsert({
        fechaValor: r.date,
        fetchedAt: r.fetchedAt,
        usd: r.usd,
        eur: r.eur,
        uvc: r.uvc,
        idi: r.idi,
        sources: r.sources,
      });
    }
    rows = await store.load();
  }
  return rows;
}

async function getLatest({ autoRefresh = true } = {}) {
  let rows = await loadWithSeed();
  const last = rows[rows.length - 1];
  const age = last ? Date.now() - Date.parse(last.fetchedAt) : Infinity;
  let error = null;
  if (autoRefresh && age > STALE_MS) {
    try { await refresh(FAST); rows = await store.load(); }
    catch (e) { error = e.message; }
  }
  const latest = store.withChange(rows);
  return { latest, lastError: error || (latest && latest.bcvError) || null };
}

async function getHistory({ from, to } = {}) {
  let rows = await loadWithSeed();
  if (from) rows = rows.filter(r => r.date >= from);
  if (to) rows = rows.filter(r => r.date <= to);
  return rows;
}

async function forceRefresh() {
  const rows = await loadWithSeed();
  const last = rows[rows.length - 1];
  if (last && Date.now() - Date.parse(last.fetchedAt) < 60 * 1000) {
    return { latest: store.withChange(rows), bcvError: last.bcvError, throttled: true };
  }
  return refresh(FAST);
}

/**
 * Actualización manual desde el Panel de Administración protegido por contraseña.
 * Permite corregir o actualizar USD, EUR, UVC e IDI para una fecha valor.
 */
async function manualUpdate(payload = {}) {
  await loadWithSeed();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(payload.date || ''))
    ? String(payload.date)
    : new Date().toLocaleDateString('en-CA', { timeZone: process.env.TZ || 'America/Caracas' });

  const reading = {
    fechaValor: date,
    fetchedAt: new Date().toISOString(),
    bcvError: null,
    sources: {},
  };

  let updatedCount = 0;
  for (const k of store.KEYS) {
    if (payload[k] !== undefined && payload[k] !== null && payload[k] !== '') {
      const val = Number(String(payload[k]).replace(',', '.'));
      if (!Number.isFinite(val) || val <= 0) {
        throw new Error(`El valor de ${k.toUpperCase()} debe ser un número positivo.`);
      }
      reading[k] = val;
      reading.sources[k] = 'manual';
      updatedCount++;
    }
  }
  if (updatedCount === 0) {
    throw new Error('Debes indicar al menos un indicador válido para actualizar.');
  }

  await store.upsert(reading);
  return { ok: true, latest: await store.latestWithChange() };
}

module.exports = { getLatest, getHistory, forceRefresh, manualUpdate, dailyJob, FAST };
