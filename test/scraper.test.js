'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseBcvHtml, parseIdiTableHtml, parseVeNumber } = require('../src/scraper');

test('parseVeNumber convierte formato venezolano', () => {
  assert.strictEqual(parseVeNumber(' 241,57890000 '), 241.5789);
  assert.strictEqual(parseVeNumber('1.234,5678'), 1234.5678);
  assert.strictEqual(parseVeNumber(''), null);
});

test('parseBcvHtml lee dólar, euro, fecha valor, IDI y UVC', () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixture-bcv.html'), 'utf8');
  const r = parseBcvHtml(html);
  assert.deepStrictEqual(r, { usd: 241.5789, eur: 279.01234567, idi: 1234.5678, uvc: 240.1122, fechaValor: '2026-11-25' });
});

test('parseBcvHtml usa respaldo por texto si cambian los ids', () => {
  const r = parseBcvHtml('<body>USD 39,18130000 EUR 42,41767538 Fecha Valor: Martes, 22 Octubre 2024</body>');
  assert.strictEqual(r.usd, 39.1813);
  assert.strictEqual(r.eur, 42.41767538);
  assert.strictEqual(r.fechaValor, '2024-10-22');
  assert.strictEqual(r.idi, null);
});

test('store conserva el último valor conocido y calcula variación', async () => {
  process.env.HISTORY_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bcv-')), 'h.json');
  delete require.cache[require.resolve('../src/store')];
  const store = require('../src/store');
  await store.upsert({ fechaValor: '2026-11-24', fetchedAt: '2026-11-24T13:00:00Z', usd: 200, eur: 230, uvc: 199, idi: 1000 });
  await store.upsert({ fechaValor: '2026-11-25', fetchedAt: '2026-11-25T13:00:00Z', usd: 210, eur: 230, uvc: null, idi: 1010, sources: { usd: 'respaldo' } });
  const l = await store.latestWithChange();
  assert.strictEqual(l.sources.usd, 'respaldo');
  assert.strictEqual(l.uvc, 199);
  assert.deepStrictEqual(l.stale, ['uvc']);
  assert.strictEqual(Math.round(l.change.usd * 100) / 100, 5);
});

test('mensaje de WhatsApp incluye los cuatro indicadores', () => {
  const { buildText } = require('../src/notify');
  const t = buildText({ date: '2026-11-25', usd: 241.5, eur: 279, uvc: 240, idi: 1234, stale: [], change: { usd: 1.2, eur: -0.5, uvc: null, idi: 0.1 } });
  for (const s of ['Dólar BCV', 'Euro BCV', 'UVC', 'IDI', '▲ 1.20%', '▼ 0.50%']) assert.ok(t.includes(s), s);
});

test('fetchRates usa el respaldo cuando el BCV falla', async () => {
  const http = require('http');
  const srv = http.createServer((req, res) => {
    if (req.url.startsWith('/bcv')) { res.statusCode = 503; return res.end('caído'); }
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/dolares/oficial') return res.end(JSON.stringify({ promedio: 919.8227, fechaActualizacion: '2026-11-24T00:00:00-04:00' }));
    if (req.url === '/v1/euros/oficial') return res.end(JSON.stringify({ promedio: 1012.21844036, fechaActualizacion: '2026-11-25T00:00:00-04:00' }));
    res.statusCode = 404; res.end();
  });
  await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  process.env.BCV_URL = base + '/bcv';
  process.env.FALLBACK_URL = base + '/v1';
  delete require.cache[require.resolve('../src/scraper')];
  const { fetchRates } = require('../src/scraper');
  const r = await fetchRates({ bcvRetries: 1, bcvTimeoutMs: 2000 });
  srv.close();
  assert.strictEqual(r.usd, 919.8227);
  assert.strictEqual(r.eur, 1012.21844036);
  assert.strictEqual(r.fechaValor, '2026-11-25');
  assert.deepStrictEqual(r.sources, { usd: 'respaldo', eur: 'respaldo' });
  assert.match(r.bcvError, /503/);
});

test('parseIdiTableHtml extrae serie diaria de IDI del BCV', () => {
  const html = `<table><tbody>
    <tr><td>30-11-2026</td><td>928,54540000</td><td>N/A</td><td>4,53960976</td></tr>
    <tr><td>27-11-2026</td><td>926,35920000</td><td>N/A</td><td>4,52892155</td></tr>
  </tbody></table>`;
  const rows = parseIdiTableHtml(html);
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(rows[0], { date: '2026-11-27', usd: 926.3592, idi: 4.52892155, uvc: 4.52892155 });
  assert.deepStrictEqual(rows[1], { date: '2026-11-30', usd: 928.5454, idi: 4.53960976, uvc: 4.53960976 });
});

test('panel admin exige contraseña y permite actualización manual', async () => {
  const http = require('http');
  process.env.HISTORY_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bcv-adm-')), 'h.json');
  process.env.ADMIN_KEY = 'secreto-test';
  delete require.cache[require.resolve('../src/store')];
  delete require.cache[require.resolve('../src/api')];
  delete require.cache[require.resolve('../src/auth')];
  delete require.cache[require.resolve('../src/server')];
  const { app } = require('../src/server');
  const srv = http.createServer(app);
  await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;

  const bad = await fetch(`${base}/api/admin-update`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'wrong', uvc: 4.6 }),
  });
  assert.strictEqual(bad.status, 401);

  const ok = await fetch(`${base}/api/admin-update`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'secreto-test', date: '2026-11-30', uvc: 4.6123, idi: 4.6123 }),
  });
  const body = await ok.json();
  srv.close();
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(body.ok, true);
  assert.strictEqual(body.latest.uvc, 4.6123);
  assert.strictEqual(body.latest.sources.uvc, 'manual');
});
