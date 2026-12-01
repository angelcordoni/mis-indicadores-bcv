'use strict';
/**
 * Histórico (un registro por fecha valor).
 *  - En tu PC: archivo data/history.json.
 *  - En Vercel con Blob: Vercel Blob (si existe BLOB_READ_WRITE_TOKEN).
 *  - En Vercel sin Blob: lee la base inicial de data/history.json y guarda cambios en /tmp + memoria.
 */
const fs = require('fs');
const path = require('path');

const KEYS = ['usd', 'eur', 'uvc', 'idi'];
const BLOB_PATH = 'bcv/history.json';
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const repoFileName = () => process.env.HISTORY_FILE || path.join(__dirname, '..', 'data', 'history.json');
const writableFileName = () => (process.env.VERCEL && !process.env.HISTORY_FILE)
  ? path.join('/tmp', 'bcv-history.json')
  : repoFileName();
const access = () => process.env.BLOB_ACCESS || 'private';

let memo = null; // caché en memoria por instancia

async function load() {
  if (useBlob()) {
    const { get } = require('@vercel/blob');
    try {
      const r = await get(BLOB_PATH, { access: access(), useCache: false });
      if (!r) return [];
      const rows = JSON.parse(await new Response(r.stream).text());
      memo = Array.isArray(rows) ? rows : [];
      return memo;
    } catch (e) {
      if (e && /not.?found/i.test(e.name + e.message)) return [];
      if (memo) return memo;
      throw e;
    }
  }
  const candidates = [writableFileName(), repoFileName()];
  for (const f of candidates) {
    try {
      const rows = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (Array.isArray(rows)) {
        memo = rows;
        return rows;
      }
    } catch {
      // intenta el siguiente archivo
    }
  }
  return Array.isArray(memo) ? memo : [];
}

async function save(rows) {
  memo = rows;
  if (useBlob()) {
    const { put } = require('@vercel/blob');
    await put(BLOB_PATH, JSON.stringify(rows), {
      access: access(), addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60,
    });
    return;
  }
  const f = writableFileName();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(rows, null, 2));
  fs.renameSync(f + '.tmp', f);
}

/**
 * Guarda una lectura. Si un indicador no se pudo leer, conserva el último valor conocido
 * y lo marca en `stale`. `sources` indica de dónde salió cada valor (bcv o respaldo).
 */
async function upsert(reading) {
  const rows = await load();
  const date = reading.fechaValor || reading.fetchedAt.slice(0, 10);
  const prev = rows.filter(r => r.date < date).sort((a, b) => a.date.localeCompare(b.date)).pop();
  const existing = rows.find(r => r.date === date) || {};
  const row = { date, fetchedAt: reading.fetchedAt, bcvError: reading.bcvError || null, stale: [], sources: { ...(existing.sources || {}) } };
  for (const k of KEYS) {
    if (reading[k] != null) {
      row[k] = reading[k];
      row.sources[k] = (reading.sources && reading.sources[k]) || 'bcv';
    } else if (existing[k] != null) {
      row[k] = existing[k];
      if (existing.stale && existing.stale.includes(k)) row.stale.push(k);
    } else if (prev && prev[k] != null) {
      row[k] = prev[k]; row.stale.push(k);
    } else row[k] = null;
  }
  const i = rows.findIndex(r => r.date === date);
  if (i >= 0) rows[i] = row; else rows.push(row);
  rows.sort((a, b) => a.date.localeCompare(b.date));
  await save(rows);
  return row;
}

function withChange(rows) {
  const last = rows[rows.length - 1] || null;
  const prev = rows[rows.length - 2] || null;
  if (!last) return null;
  const change = {};
  for (const k of KEYS) change[k] = prev && prev[k] && last[k] != null ? ((last[k] - prev[k]) / prev[k]) * 100 : null;
  return { ...last, prevDate: prev ? prev.date : null, change };
}

async function latestWithChange() { return withChange(await load()); }

module.exports = { load, upsert, latestWithChange, withChange, KEYS };
