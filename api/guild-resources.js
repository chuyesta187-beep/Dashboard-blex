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
  if (!session) return res.status(401).json({ error: "Inicia sesión con Discord para continuar." });

  const guildId = String(req.query.guildId || "");
  const type = String(req.query.type || "");
  const query = String(req.query.q || "").trim().slice(0, 80);
  if (!/^\d{17,20}$/.test(guildId)) return res.status(400).json({ error: "Servidor no válido." });
  if (!["channels", "roles", "members", "categories"].includes(type)) return res.status(400).json({ error: "Tipo de búsqueda no válido." });
  if ((type === "members") && query.length < 2) return res.status(200).json({ items: [], requiresQuery: true });

  try {
    const userGuildsResponse = await fetch("https://discord.com/api/users/@me/guilds", {
      headers: { Authorization: "Bearer " + session.accessToken }
    });
    if (!userGuildsResponse.ok) return res.status(401).json({ error: "No se pudo verificar tu cuenta de Discord." });
    const userGuilds = await userGuildsResponse.json();
    const selectedGuild = userGuilds.find(g => g.id === guildId);
    if (!selectedGuild || !(selectedGuild.owner === true || (BigInt(selectedGuild.permissions || "0") & 8n) === 8n)) {
      return res.status(403).json({ error: "No tienes permiso de administrador en este servidor." });
    }

    const botToken = process.env.DISCORD_BOT_TOKEN;
    if (!botToken) return res.status(503).json({ error: "Falta configurar DISCORD_BOT_TOKEN en Vercel." });
    const endpoint = type === "channels" || type === "categories"
      ? "https://discord.com/api/guilds/" + guildId + "/channels"
      : type === "roles"
        ? "https://discord.com/api/guilds/" + guildId + "/roles"
        : "https://discord.com/api/guilds/" + guildId + "/members/search?query=" + encodeURIComponent(query) + "&limit=25";
    const response = await fetch(endpoint, { headers: { Authorization: "Bot " + botToken } });
    if (!response.ok) {
      const message = response.status === 403
        ? "BLEX IA no tiene permiso para consultar estos datos."
        : response.status === 404
          ? "BLEX IA no está en este servidor."
          : "Discord no pudo entregar los datos del servidor.";
      return res.status(response.status === 429 ? 503 : response.status).json({ error: message });
    }
    const data = await response.json();
    let items = [];
    if (type === "channels" || type === "categories") {
      items = (Array.isArray(data) ? data : []).filter(c => type === "categories" ? c.type === 4 : [0, 5, 15,  announcementType()].includes(c.type))
        .map(c => ({ id: c.id, name: c.name, kind: c.type === 4 ? "Categoría" : c.type === 5 ? "Anuncios" : c.type === 15 ? "Foro" : "Canal" }));
    } else if (type === "roles") {
      items = (Array.isArray(data) ? data : []).filter(r => r.name !== "@everyone" && !r.managed)
        .map(r => ({ id: r.id, name: r.name, kind: "Rol" }));
    } else {
      items = (Array.isArray(data) ? data : []).map(m => ({
        id: m.user.id,
        name: m.nick || m.user.global_name || m.user.username,
        username: m.user.username,
        kind: "Miembro",
        avatar: m.user.avatar ? "https://cdn.discordapp.com/avatars/" + m.user.id + "/" + m.user.avatar + ".png?size=64" : null
      }));
    }
    if (query && type !== "members") {
      const q = query.toLocaleLowerCase();
      items = items.filter(item => item.name.toLocaleLowerCase().includes(q));
    }
    return res.status(200).json({ items: items.slice(0, 100) });
  } catch (error) {
    console.error("Guild resources error:", error);
    return res.status(502).json({ error: "No se pudieron consultar los recursos de Discord." });
  }
};

function announcementType() { return 5; }
