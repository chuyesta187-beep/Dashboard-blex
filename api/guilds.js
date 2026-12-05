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

    const botToken = process.env.DISCORD_BOT_TOKEN;
    let botGuildIds = new Set();
    if (botToken) {
      // Comprobar cada servidor con el endpoint de servidor de Discord:
      // una respuesta correcta significa que el bot pertenece a ese servidor.
      for (let i = 0; i < userGuilds.length; i += 5) {
        const batch = userGuilds.slice(i, i + 5);
        const checks = await Promise.all(batch.map(async guild => {
          const check = await fetch("https://discord.com/api/guilds/" + encodeURIComponent(guild.id), {
            headers: { Authorization: "Bot " + botToken }
          });
          return check.ok ? guild.id : null;
        }));
        checks.filter(Boolean).forEach(id => botGuildIds.add(id));
      }
    }

    // Mostrar solo servidores propios o donde el usuario tenga Administrador (permiso 0x8).
    const guilds = userGuilds
      .filter(g => g.owner === true || (BigInt(g.permissions || "0") & 8n) === 8n)
      .map(g => ({
        id: g.id,
        name: g.name,
        icon: g.icon,
        owner: g.owner,
        permissions: g.permissions,
        botPresent: botGuildIds.has(g.id)
      }));
    return res.status(200).json({ guilds, botCheckAvailable: Boolean(botToken) });
  } catch (error) {
    console.error("Guild list error:", error);
    return res.status(502).json({ error: "No se pudieron cargar los servidores." });
  }
};
