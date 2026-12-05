const crypto = require("crypto");

function cookies(header = "") {
  return Object.fromEntries(header.split(";").map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.indexOf("=");
    return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))];
  }));
}

function readSession(req) {
  const token = cookies(req.headers.cookie).blex_session;
  const secret = process.env.SESSION_SECRET;
  if (!token || !secret) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return data.exp > Date.now() && data.accessToken ? data : null;
  } catch { return null; }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const session = readSession(req);
  if (!session) return res.status(401).json({ error: "Sesión no válida" });

  try {
    const userResponse = await fetch("https://discord.com/api/users/@me/guilds", {
      headers: { Authorization: "Bearer " + session.accessToken }
    });
    if (!userResponse.ok) throw new Error("No se pudieron obtener los servidores del usuario");
    const userGuilds = await userResponse.json();

    let botGuildIds = new Set();
    if (process.env.DISCORD_BOT_TOKEN) {
      const botResponse = await fetch("https://discord.com/api/users/@me/guilds", {
        headers: { Authorization: "Bot " + process.env.DISCORD_BOT_TOKEN }
      });
      if (!botResponse.ok) throw new Error("No se pudo comprobar la presencia de BLEX IA");
      const botGuilds = await botResponse.json();
      botGuildIds = new Set(botGuilds.map(g => g.id));
    }

    const guilds = userGuilds.map(g => ({
      id: g.id,
      name: g.name,
      icon: g.icon,
      owner: g.owner,
      permissions: g.permissions,
      botPresent: botGuildIds.has(g.id)
    }));
    return res.status(200).json({ guilds, botCheckAvailable: Boolean(process.env.DISCORD_BOT_TOKEN) });
  } catch (error) {
    console.error("Guild list error:", error);
    return res.status(502).json({ error: "No se pudieron cargar los servidores." });
  }
};
