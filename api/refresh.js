const { forceRefresh } = require('../src/api');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });
  try { res.status(200).json({ ok: true, ...(await forceRefresh()) }); }
  catch (e) { res.status(502).json({ ok: false, error: e.message }); }
};
