const crypto = require('crypto');
function cookies(header = '') {
  return Object.fromEntries(header.split(';').map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.indexOf('='); return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))];
  }));
}
function readSession(req) {
  const token = cookies(req.headers.cookie).blex_session, secret = process.env.SESSION_SECRET;
  if (!token || !secret) return null;
  const [payload, signature] = token.split('.'); if (!payload || !signature) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try { const value = JSON.parse(Buffer.from(payload, 'base64url').toString()); return value.exp > Date.now() && value.accessToken ? value : null; } catch { return null; }
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Método no permitido.' });
  const session = readSession(req);
  if (!session) return res.status(401).json({ error: 'Inicia sesión con Discord.' });
  const body = req.method === 'POST' ? (req.body || {}) : {};
  const guildId = String(req.method === 'GET' ? req.query.guildId : body.guildId || '');
  if (!/^\d{17,20}$/.test(guildId)) return res.status(400).json({ error: 'Servidor no válido.' });
  try {
    const guildsResponse = await fetch('https://discord.com/api/users/@me/guilds', { headers: { Authorization: 'Bearer ' + session.accessToken } });
    if (!guildsResponse.ok) return res.status(401).json({ error: 'No se pudo verificar Discord.' });
    const guilds = await guildsResponse.json();
    const guild = guilds.find(g => g.id === guildId);
    if (!guild || !(guild.owner === true || (BigInt(guild.permissions || '0') & 8n) === 8n)) return res.status(403).json({ error: 'Necesitas ser dueño o administrador del servidor.' });
    const apiUrl = String(process.env.BLEX_API_URL || '').replace(/\/$/, '');
    const apiKey = process.env.BLEX_DASHBOARD_API_KEY;
    if (!apiUrl || !apiKey) return res.status(503).json({ error: 'Faltan BLEX_API_URL o BLEX_DASHBOARD_API_KEY en Vercel.' });
    const url = apiUrl + '/guilds/' + encodeURIComponent(guildId) + '/config' + (req.method === 'GET' && req.query.module ? '?module=' + encodeURIComponent(req.query.module) : '');
    const upstream = await fetch(url, {
      method: req.method,
      headers: { 'x-blex-api-key': apiKey, ...(req.method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      body: req.method === 'POST' ? JSON.stringify({ module: body.module, config: body.config }) : undefined
    });
    const result = await upstream.json().catch(()=>({}));
    return res.status(upstream.status).json(result);
  } catch (error) {
    console.error('Dashboard config proxy:', error);
    return res.status(502).json({ error: 'No se pudo conectar con la API de BLEX IA. Comprueba que la URL sea HTTPS y esté accesible.' });
  }
};
