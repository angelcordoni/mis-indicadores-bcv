'use strict';
const crypto = require('crypto');

/**
 * Protección administrativa y de cron:
 * - `isAdmin(req)`: exige ADMIN_KEY en Vercel; en local permite si no se configuró ADMIN_KEY (compatibilidad /api/notify-now).
 * - `verifyAdminPassword(req, bodyPassword)`: exige contraseña explícita siempre. En Vercel usa ADMIN_KEY;
 *   en local usa ADMIN_KEY o la clave por defecto 'bcv-admin' si ADMIN_KEY no está definida.
 */
function safeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb || sa.length !== sb.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sa), Buffer.from(sb));
}

function extractGivenKey(req, bodyPassword) {
  if (bodyPassword) return String(bodyPassword);
  const url = new URL(req.url || '/', 'http://x');
  return String(req.headers['x-admin-key'] || url.searchParams.get('key') || '');
}

function isAdmin(req) {
  const key = process.env.ADMIN_KEY;
  if (!key) return !process.env.VERCEL;
  return safeEqual(extractGivenKey(req), key);
}

function verifyAdminPassword(req, bodyPassword) {
  const configured = process.env.ADMIN_KEY;
  if (process.env.VERCEL && !configured) return false;
  const expected = configured || process.env.ADMIN_DEFAULT_KEY || 'bcv-admin';
  const given = extractGivenKey(req, bodyPassword);
  return safeEqual(given, expected);
}

/** Vercel Cron envía "Authorization: Bearer <CRON_SECRET>". */
function isCron(req) {
  const secret = process.env.CRON_SECRET;
  return !!secret && safeEqual(req.headers.authorization, `Bearer ${secret}`);
}

module.exports = { isAdmin, verifyAdminPassword, isCron };
