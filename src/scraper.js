'use strict';
/**
 * Scraper del Banco Central de Venezuela (https://www.bcv.org.ve) y respaldo DolarApi.
 *  - Dólar y Euro: bloques <div id="dolar"> y <div id="euro"> de la portada BCV,
 *    con respaldo/tiempo real vía ve.dolarapi.com.
 *  - Fecha valor: <span class="date-display-single" content="AAAA-MM-DDT...">.
 *  - IDI y UVC: se buscan en la portada, en BCV_INDICATORS_URL y en la tabla oficial
 *    de bcv.org.ve/estadisticas/indice-de-inversion (y Tasas de Interés / Créditos).
 */
const cheerio = require('cheerio');
const { fetch, Agent } = require('undici');

const DEFAULT_URL = 'https://www.bcv.org.ve/';
const DEFAULT_IDI_URL = 'https://www.bcv.org.ve/estadisticas/indice-de-inversion';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

/** Convierte "1.234,56789" o "39,1813" a número. */
function parseVeNumber(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(/[^\d.,-]/g, '').trim();
  if (!s) return null;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

const NUM = '(\\d{1,3}(?:\\.\\d{3})*,\\d+|\\d+,\\d+|\\d+\\.\\d+)';

function findByLabel(text, labels) {
  for (const label of labels) {
    const re = new RegExp(label + '[^0-9]{0,120}?' + NUM, 'i');
    const m = text.match(re);
    if (m) return parseVeNumber(m[1]);
  }
  return null;
}

function parseCurrency($, id, code, text) {
  const strong = $(`#${id} strong`).first().text();
  let v = parseVeNumber(strong);
  if (v == null) v = findByLabel(text, [`\\b${code}\\b`]);
  return v;
}

const IDI_LABELS = ['[ÍI]ndice de Inversi[oó]n(?:\\s*\\(IDI\\))?', '\\bIDI\\b'];
const UVC_LABELS = ['Unidad de Valor de Cr[eé]dito(?:\\s*(?:Productivo|Comercial))?(?:\\s*\\(UVC[CP]?\\))?', '\\bUVC[CP]?\\b'];

/** Extrae los indicadores de un HTML del BCV. Función pura (se prueba sin red). */
function parseBcvHtml(html) {
  const $ = cheerio.load(html);
  const text = $('body').text().replace(/\s+/g, ' ');

  let fechaValor = null;
  const dateEl = $('span.date-display-single[content]').first();
  if (dateEl.length) fechaValor = String(dateEl.attr('content')).slice(0, 10);
  if (!fechaValor) {
    const m = text.match(/Fecha Valor:\s*[^,]*,\s*(\d{1,2})\s+(\w+)\s+(\d{4})/i);
    if (m) fechaValor = spanishDateToIso(m[1], m[2], m[3]);
  }

  return {
    usd: parseCurrency($, 'dolar', 'USD', text),
    eur: parseCurrency($, 'euro', 'EUR', text),
    idi: findByLabel(text, IDI_LABELS),
    uvc: findByLabel(text, UVC_LABELS),
    fechaValor,
  };
}

/**
 * Extrae las filas diarias de la tabla oficial de Índice de Inversión del BCV
 * (https://www.bcv.org.ve/estadisticas/indice-de-inversion).
 * Devuelve filas ordenadas cronológicamente: [{ date, usd, idi, uvc }].
 */
function parseIdiTableHtml(html) {
  const $ = cheerio.load(html);
  const rows = [];
  $('table tbody tr').each((_, tr) => {
    const cells = $(tr).find('td').map((__, td) => $(td).text().replace(/\s+/g, ' ').trim()).get();
    if (cells.length < 3) return;
    const dm = cells[0].match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!dm) return;
    const date = `${dm[3]}-${dm[2]}-${dm[1]}`;
    const usd = parseVeNumber(cells[1]);
    // Columna 3 es "Indice Nueva Expresión" (actual) y columna 2 es "Indice de Inversión" (N/A)
    const idi = parseVeNumber(cells[3]) ?? parseVeNumber(cells[2]);
    if (idi == null) return;
    rows.push({ date, usd, idi, uvc: idi });
  });
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function spanishDateToIso(d, mes, y) {
  const i = MESES.indexOf(mes.toLowerCase());
  if (i < 0) return null;
  return `${y}-${String(i + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

async function fetchHtml(url, { retries = 3, timeoutMs = 25000 } = {}) {
  const insecure = String(process.env.BCV_ALLOW_INSECURE_TLS).toLowerCase() === 'true';
  const dispatcher = insecure ? new Agent({ connect: { rejectUnauthorized: false } }) : undefined;
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'es-VE,es;q=0.9' },
        signal: AbortSignal.timeout(timeoutMs),
        dispatcher,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
  const cause = lastErr && lastErr.cause ? ` (${lastErr.cause.code || lastErr.cause.message})` : '';
  throw new Error(`No se pudo leer ${url} tras ${retries} intentos: ${lastErr && lastErr.message}${cause}`);
}

/** Descarga y devuelve { usd, eur, idi, uvc, fechaValor, fetchedAt, source, idiSeries }. */
async function scrapeBcv(opts = {}) {
  const url = process.env.BCV_URL || DEFAULT_URL;
  const data = parseBcvHtml(await fetchHtml(url, opts));
  let idiSeries = [];

  const extra = process.env.BCV_INDICATORS_URL;
  if (extra && (data.idi == null || data.uvc == null)) {
    try {
      const extraHtml = await fetchHtml(extra, opts);
      const more = parseBcvHtml(extraHtml);
      if (data.idi == null) data.idi = more.idi;
      if (data.uvc == null) data.uvc = more.uvc;
      if (data.idi == null) idiSeries = parseIdiTableHtml(extraHtml);
    } catch (err) {
      console.warn('[scraper] Página de indicadores no disponible:', err.message);
    }
  }

  // Solo consulta la tabla oficial de IDI cuando se usa la URL oficial del BCV o se configura BCV_IDI_URL
  const idiUrl = process.env.BCV_IDI_URL !== undefined
    ? process.env.BCV_IDI_URL
    : (url === DEFAULT_URL ? DEFAULT_IDI_URL : '');

  if (idiUrl && data.idi == null) {
    try {
      const idiHtml = await fetchHtml(idiUrl, { ...opts, retries: 1 });
      idiSeries = parseIdiTableHtml(idiHtml);
      if (idiSeries.length) {
        const latestIdi = idiSeries[idiSeries.length - 1];
        data.idi = latestIdi.idi;
        if (data.uvc == null) data.uvc = latestIdi.uvc;
      }
    } catch (err) {
      console.warn('[scraper] Tabla oficial de IDI no disponible:', err.message);
    }
  }

  // Por normativa BCV, si se obtuvo IDI oficial pero no hay UVC separada, 1 UVC = IDI Bs.
  if (data.idi != null && data.uvc == null) {
    data.uvc = data.idi;
  }

  if (data.usd == null && data.eur == null) {
    throw new Error('La página del BCV cargó pero no se encontraron las tasas: es posible que cambiara su estructura.');
  }
  const sources = {};
  for (const k of ['usd', 'eur', 'uvc', 'idi']) if (data[k] != null) sources[k] = 'bcv';
  return { ...data, sources, idiSeries, fetchedAt: new Date().toISOString(), source: url };
}

/**
 * Fuente de respaldo y tiempo real: DolarApi (ve.dolarapi.com), que replica la tasa oficial del BCV.
 * Solo trae dólar y euro (no UVC ni IDI).
 */
const FALLBACK_URL = process.env.FALLBACK_URL || 'https://ve.dolarapi.com/v1';
async function fetchFallback({ timeoutMs = 10000 } = {}) {
  const get = async p => {
    const r = await fetch(`${FALLBACK_URL}${p}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new Error(`Respaldo HTTP ${r.status} en ${p}`);
    return r.json();
  };
  const [usd, eur] = await Promise.allSettled([get('/dolares/oficial'), get('/euros/oficial')]);
  const out = { usd: null, eur: null, idi: null, uvc: null, sources: {}, fetchedAt: new Date().toISOString(), source: FALLBACK_URL };
  const dates = [];
  if (usd.status === 'fulfilled' && typeof usd.value.promedio === 'number') { out.usd = usd.value.promedio; out.sources.usd = 'respaldo'; dates.push(usd.value.fechaActualizacion); }
  if (eur.status === 'fulfilled' && typeof eur.value.promedio === 'number') { out.eur = eur.value.promedio; out.sources.eur = 'respaldo'; dates.push(eur.value.fechaActualizacion); }
  if (out.usd == null && out.eur == null) throw new Error('La fuente de respaldo tampoco respondió.');
  out.fechaValor = dates.filter(Boolean).map(d => String(d).slice(0, 10)).sort().pop() || null;
  return out;
}

/**
 * Lectura completa: primero el BCV; si falla o le faltan datos, completa con DolarApi.
 * Devuelve también `bcvError` para mostrarlo en pantalla.
 */
async function fetchRates({ bcvTimeoutMs = 25000, bcvRetries = 3 } = {}) {
  let data = null, bcvError = null;
  try { data = await scrapeBcv({ timeoutMs: bcvTimeoutMs, retries: bcvRetries }); }
  catch (e) { bcvError = e.message; }
  if (data && data.usd != null && data.eur != null) return { ...data, bcvError };
  try {
    const fb = await fetchFallback();
    if (!data) return { ...fb, bcvError };
    for (const k of ['usd', 'eur']) if (data[k] == null && fb[k] != null) { data[k] = fb[k]; data.sources[k] = 'respaldo'; }
    return { ...data, bcvError };
  } catch (e) {
    if (data) return { ...data, bcvError };
    throw new Error(`${bcvError} | ${e.message}`);
  }
}

module.exports = { scrapeBcv, fetchFallback, fetchRates, parseBcvHtml, parseIdiTableHtml, parseVeNumber };
