const { dailyJob, FAST } = require('../src/api');
const { isAdmin } = require('../src/auth');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });
  if (!isAdmin(req)) return res.status(401).json({ ok: false, error: 'Clave de administrador incorrecta.' });
  try { res.status(200).json(await dailyJob({ ...FAST })); }
  catch (e) { res.status(500).json({ ok: false, error: e.message }); }
};
