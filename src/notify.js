'use strict';
/** Envío del reporte diario de Monitor BCV Pro por correo (SMTP) y WhatsApp (CallMeBot o Twilio). */
const nodemailer = require('nodemailer');
const { fetch } = require('undici');

const LABELS = { usd: 'Dólar BCV', eur: 'Euro BCV', uvc: 'UVC', idi: 'IDI' };
const UNITS = { usd: 'Bs/USD', eur: 'Bs/EUR', uvc: 'Bs./UVC', idi: '' };
const DECIMALS = { usd: 4, eur: 4, uvc: 4, idi: 4 };

const fmt = (n, min = 2, max = 4) => n == null ? 'no disponible'
  : Number(n).toLocaleString('es-VE', { minimumFractionDigits: min, maximumFractionDigits: max });
const fmtVal = (k, n) => fmt(n, k === 'uvc' || k === 'idi' ? 4 : 2, DECIMALS[k] || 4);
const fmtPct = p => p == null ? '' : `${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(2)}%`;

// Zona horaria del reporte. En Vercel process.env.TZ vale ":UTC", que no es válido para Intl,
// así que solo se usa si es un nombre IANA válido; si no, se usa la hora de Venezuela.
function reportTimeZone() {
  const tz = String(process.env.TZ || '').replace(/^:/, '');
  try {
    if (tz && tz !== 'UTC') {
      new Intl.DateTimeFormat('es-VE', { timeZone: tz });
      return tz;
    }
  } catch {
    // zona horaria inválida: se usa la de Venezuela
  }
  return 'America/Caracas';
}

function fmtUpdatedAt(fetchedAt) {
  if (!fetchedAt) return '';
  return new Date(fetchedAt).toLocaleString('es-VE', {
    timeZone: reportTimeZone(),
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function buildText(s) {
  const updated = fmtUpdatedAt(s.fetchedAt);
  const lines = [
    `📊 *Monitor BCV Pro — Reporte Diario*`,
    `Fecha Valor: *${s.date}*${updated ? ` · Act: ${updated}` : ''}`,
    '',
  ];
  for (const k of Object.keys(LABELS)) {
    const stale = s.stale && s.stale.includes(k) ? ' (último valor conocido)'
      : s.sources && s.sources[k] === 'respaldo' ? ' (fuente de respaldo)'
      : s.sources && s.sources[k] === 'manual' ? ' (manual)' : '';
    lines.push(`• ${LABELS[k]}: ${fmtVal(k, s[k])} ${UNITS[k]} ${fmtPct(s.change && s.change[k])}${stale}`.replace(/\s+$/, ''));
  }
  lines.push('', 'Fuente: Banco Central de Venezuela (bcv.org.ve) · respaldo: ve.dolarapi.com');
  return lines.join('\n');
}

function buildHtml(s) {
  const updated = fmtUpdatedAt(s.fetchedAt);
  const rows = Object.keys(LABELS).map(k => {
    const p = s.change && s.change[k];
    const color = p == null ? '#64748b' : p >= 0 ? '#10b981' : '#ef4444';
    const note = s.stale && s.stale.includes(k) ? '<br><small style="color:#d97706">último valor conocido</small>'
      : s.sources && s.sources[k] === 'respaldo' ? '<br><small style="color:#64748b">fuente de respaldo (DolarApi)</small>'
      : s.sources && s.sources[k] === 'manual' ? '<br><small style="color:#6366f1">actualización manual</small>' : '';
    return `<tr>
      <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0f172a">${LABELS[k]}</td>
      <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:Consolas,monospace;font-weight:700;color:#0f172a">${fmtVal(k, s[k])} ${UNITS[k]}${note}</td>
      <td style="padding:12px 14px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;color:${color}">${fmtPct(p) || '—'}</td>
    </tr>`;
  }).join('');

  return `<div style="background:#f8fafc;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
    <div style="max-width:580px;margin:auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:22px">
      <h2 style="margin:0 0 4px;color:#0f172a">Monitor BCV Pro — Reporte Diario</h2>
      <p style="margin:0 0 16px;color:#64748b;font-size:13px">
        Fecha Valor BCV: <b style="color:#0f172a">${s.date}</b>
        ${s.prevDate ? ` · vs ${s.prevDate}` : ''}
        ${updated ? `<br>Última actualización: ${updated}` : ''}
      </p>
      <table style="border-collapse:collapse;width:100%;font-size:14px">
        <tr style="background:#f1f5f9">
          <th style="padding:10px 14px;text-align:left;color:#475569">Indicador</th>
          <th style="padding:10px 14px;text-align:right;color:#475569">Valor</th>
          <th style="padding:10px 14px;text-align:right;color:#475569">Variación</th>
        </tr>
        ${rows}
      </table>
      <p style="font-size:12px;color:#64748b;margin:16px 0 0">Fuente oficial: Banco Central de Venezuela (bcv.org.ve) · Respaldo: ve.dolarapi.com</p>
    </div>
  </div>`;
}

async function sendEmail(summary) {
  const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, MAIL_FROM, MAIL_TO } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !MAIL_TO) throw new Error('Faltan variables SMTP_* o MAIL_TO en .env');
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT || 465),
    secure: String(SMTP_SECURE ?? 'true') === 'true',
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });
  const info = await transporter.sendMail({
    from: MAIL_FROM || SMTP_USER,
    to: MAIL_TO,
    subject: `Monitor BCV Pro · ${summary.date} · USD ${fmt(summary.usd, 2, 2)} · EUR ${fmt(summary.eur, 2, 2)}`,
    text: buildText(summary).replace(/\*/g, ''),
    html: buildHtml(summary),
  });
  return info.messageId;
}

async function sendWhatsApp(summary) {
  const text = buildText(summary);
  const provider = (process.env.WHATSAPP_PROVIDER || 'callmebot').toLowerCase();
  const phone = (process.env.WHATSAPP_PHONE || '').replace(/[^\d]/g, '');
  if (!phone) throw new Error('Falta WHATSAPP_PHONE en .env');

  if (provider === 'twilio') {
    const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_WHATSAPP_FROM: from } = process.env;
    if (!sid || !token || !from) throw new Error('Faltan TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN o TWILIO_WHATSAPP_FROM');
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ From: from, To: `whatsapp:+${phone}`, Body: text }),
    });
    if (!res.ok) throw new Error(`Twilio respondió ${res.status}: ${await res.text()}`);
    return (await res.json()).sid;
  }

  const apikey = process.env.CALLMEBOT_APIKEY;
  if (!apikey) throw new Error('Falta CALLMEBOT_APIKEY en .env');
  const url = `https://api.callmebot.com/whatsapp.php?phone=${phone}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apikey)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const body = await res.text();
  if (!res.ok || /error/i.test(body.slice(0, 300))) throw new Error(`CallMeBot respondió ${res.status}: ${body.slice(0, 200)}`);
  return 'ok';
}

/** Envía por los canales activos y devuelve el resultado de cada uno sin detenerse si uno falla. */
async function notifyAll(summary) {
  const results = {};
  if (String(process.env.NOTIFY_EMAIL ?? 'true') === 'true') {
    try { results.email = { ok: true, id: await sendEmail(summary) }; }
    catch (e) { results.email = { ok: false, error: e.message }; }
  }
  if (String(process.env.NOTIFY_WHATSAPP ?? 'true') === 'true') {
    try { results.whatsapp = { ok: true, id: await sendWhatsApp(summary) }; }
    catch (e) { results.whatsapp = { ok: false, error: e.message }; }
  }
  return results;
}

module.exports = { notifyAll, sendEmail, sendWhatsApp, buildText, buildHtml };
