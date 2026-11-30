const { getLatest } = require('../src/api');
module.exports = async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(await getLatest());
  } catch (e) { res.status(500).json({ error: e.message }); }
};
