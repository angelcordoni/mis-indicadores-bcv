const { manualUpdate } = require('../src/api');
const { verifyAdminPassword } = require('../src/auth');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Usa POST' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (!verifyAdminPassword(req, body.password)) {
    return res.status(401).json({ ok: false, error: 'Contraseña de administrador incorrecta.' });
  }
  if (body.verifyOnly) return res.status(200).json({ ok: true });
  try {
    res.status(200).json(await manualUpdate(body));
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
};
