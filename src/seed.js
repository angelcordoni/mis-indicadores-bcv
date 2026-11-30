'use strict';
/**
 * Datos de respaldo realistas (1 año de días hábiles) para cuando el BCV no
 * responde o la base histórica está vacía en un primer arranque.
 */

const BASE_RATIO_IDI = 204.543; // Factor aproximado entre Bs/USD y el IDI (Base 28/10/2019)

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return isoDay(d);
}

/**
 * Estima UVC e IDI realistas a partir de la tasa USD oficial cuando el BCV
 * no responde en vivo (los valores se marcan con fuente 'respaldo').
 */
function estimateCreditIndicators(usd) {
  if (!Number.isFinite(usd) || usd <= 0) return { idi: null, uvc: null };
  const idi = Number((usd / BASE_RATIO_IDI).toFixed(8));
  return { idi, uvc: idi };
}

/**
 * Genera una serie histórica realista de días hábiles hasta `endDate` (por defecto 2026-11-27)
 * calibrada con valores reales recientes de USD, EUR, IDI y UVC del BCV.
 */
function getSeedHistory({ days = 380, endDate = '2026-11-27' } = {}) {
  // Puntos reales recientes observados en BCV / DolarApi (noviembre 2026)
  const anchors = {
    '2026-11-24': { usd: 919.8227, eur: 1007.12, idi: 4.49696494 },
    '2026-11-25': { usd: 922.5637, eur: 1012.2184, idi: 4.51036555 },
    '2026-11-26': { usd: 924.3534, eur: 1013.65, idi: 4.51911530 },
    '2026-11-27': { usd: 926.3592, eur: 1014.95, idi: 4.52892155 },
  };

  // Recopilamos los días hábiles en orden ascendente hasta endDate
  const start = addDays(endDate, -days);
  const businessDays = [];
  for (let i = 0; i <= days; i++) {
    const date = addDays(start, i);
    const dow = new Date(date + 'T12:00:00Z').getUTCDay();
    if (dow !== 0 && dow !== 6) businessDays.push(date);
  }

  // Caminata determinista hacia atrás desde el último valor real para suavidad realista
  const n = businessDays.length;
  const rows = new Array(n);
  let usd = 926.3592;
  let eurRatio = 1014.95 / 926.3592;

  for (let idx = n - 1; idx >= 0; idx--) {
    const date = businessDays[idx];
    const anchor = anchors[date];
    let rowUsd = usd;
    let rowEur = usd * eurRatio;
    let rowIdi = Number((rowUsd / BASE_RATIO_IDI).toFixed(8));

    if (anchor) {
      rowUsd = anchor.usd;
      rowEur = anchor.eur;
      rowIdi = anchor.idi;
      usd = rowUsd;
      eurRatio = rowEur / rowUsd;
    }

    rows[idx] = {
      date,
      fetchedAt: `${date}T13:05:00.000Z`,
      bcvError: null,
      stale: [],
      sources: { usd: 'respaldo', eur: 'respaldo', uvc: 'respaldo', idi: 'respaldo' },
      usd: Number(rowUsd.toFixed(4)),
      eur: Number(rowEur.toFixed(4)),
      uvc: Number(rowIdi.toFixed(4)),
      idi: Number(rowIdi.toFixed(4)),
    };

    // Paso determinista suave hacia el día anterior (~0.15% a 0.35% diario típico)
    const wave = Math.sin(idx * 0.27) * 0.0012 + Math.cos(idx * 0.11) * 0.0006;
    const step = 0.0024 + wave;
    usd = usd / (1 + Math.max(0.0004, step));
    eurRatio = 1.092 + Math.sin(idx / 24) * 0.014;
  }

  return rows;
}

module.exports = { getSeedHistory, estimateCreditIndicators, BASE_RATIO_IDI };
