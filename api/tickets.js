const crypto = require("crypto");

const SUPPORT_STAFF_ID = "1574644219820253266";
const ALLOWED_CATEGORIES = new Set([
  "Soporte general",
  "Problema técnico",
  "Bot de Discord",
  "Web y dashboard",
  "Seguridad y reportes",
  "Sugerencias"
]);

function readSession(req) {
  const cookies = Object.fromEntries((req.headers.cookie || "").split(";").map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.indexOf("=");
    return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))];
  }));
  const token = cookies.blex_session;
  const secret = process.env.SESSION_SECRET;
  if (!token || !secret) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return data.exp > Date.now() && data.user?.id ? data : null;
  } catch { return null; }
}

async function discord(path, token, options = {}) {
  const response = await fetch("https://discord.com/api/v10" + path, {
    ...options,
    headers: {
      Authorization: "Bot " + token,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.message || "Discord rechazó la operación.");
    error.status = response.status;
    throw error;
  }
  return data;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Cookie");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });

  const session = readSession(req);
  if (!session) return res.status(401).json({ error: "Inicia sesión con Discord para abrir un ticket." });

  const botToken = process.env.DISCORD_BOT_TOKEN;
  const guildId = process.env.DISCORD_SUPPORT_GUILD_ID;
  if (!botToken || !guildId) {
    return res.status(503).json({ error: "El sistema de tickets aún no está conectado. Falta configurar el bot y el servidor de soporte." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const category = typeof body.category === "string" ? body.category.trim() : "";
    if (!ALLOWED_CATEGORIES.has(category)) return res.status(400).json({ error: "Selecciona una categoría válida." });

    const userId = String(session.user.id);
    const username = String(session.user.global_name || session.user.username || "usuario");
    const [botUser, guildChannels] = await Promise.all([
      discord("/users/@me", botToken),
      discord("/guilds/" + encodeURIComponent(guildId) + "/channels", botToken)
    ]);

    let ticketCategory = guildChannels.find(channel => channel.type === 4 && channel.name === "🎫 TICKETS");
    if (!ticketCategory) {
      ticketCategory = await discord("/guilds/" + encodeURIComponent(guildId) + "/channels", botToken, {
        method: "POST",
        body: JSON.stringify({ name: "🎫 TICKETS", type: 4 })
      });
    }

    const existingTicket = guildChannels.find(channel =>
      channel.type === 0 &&
      !String(channel.name || "").startsWith("cerrado-") &&
      channel.parent_id === ticketCategory.id &&
      typeof channel.topic === "string" &&
      channel.topic.includes("mysupport-owner:" + userId)
    );
    if (existingTicket) {
      return res.status(200).json({
        ok: true,
        channelId: existingTicket.id,
        channelName: existingTicket.name,
        channelUrl: "https://discord.com/channels/" + guildId + "/" + existingTicket.id,
        category,
        existing: true
      });
    }

    const slug = category.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 28) || "soporte";
    const suffix = crypto.randomBytes(2).toString("hex");
    const channelName = ("ticket-" + slug + "-" + suffix).slice(0, 90);
    const view = "1024";
    const sendAndRead = "68608";
    const channel = await discord("/guilds/" + encodeURIComponent(guildId) + "/channels", botToken, {
      method: "POST",
      body: JSON.stringify({
        name: channelName,
        type: 0,
        parent_id: ticketCategory.id,
        topic: "mysupport-owner:" + userId + " · Ticket de " + username.slice(0, 70) + " · Categoría: " + category,
        permission_overwrites: [
          { id: guildId, type: 0, allow: "0", deny: view },
          { id: userId, type: 1, allow: sendAndRead, deny: "0" },
          { id: SUPPORT_STAFF_ID, type: 1, allow: sendAndRead, deny: "0" },
          { id: botUser.id, type: 1, allow: sendAndRead, deny: "0" }
        ]
      })
    });

    try {
      await discord("/channels/" + encodeURIComponent(channel.id) + "/messages", botToken, {
        method: "POST",
        body: JSON.stringify({
          embeds: [{
            title: "🎫 Ticket de soporte",
            description: "Hola <@" + userId + ">. El equipo de My Support atenderá tu solicitud aquí.",
            color: 7506394,
            fields: [
              { name: "Categoría", value: category, inline: true },
              { name: "Usuario", value: "<@" + userId + ">", inline: true }
            ],
            footer: { text: "My Support · Atención privada" },
            timestamp: new Date().toISOString()
          }],
          components: [{
            type: 1,
            components: [{
              type: 2,
              style: 2,
              label: "🔒 Cerrar ticket",
              custom_id: "ticket_close:" + userId
            }]
          }],
          allowed_mentions: { parse: [], users: [userId] }
        })
      });
    } catch (messageError) {
      await discord("/channels/" + encodeURIComponent(channel.id), botToken, { method: "DELETE" }).catch(() => {});
      throw messageError;
    }

    return res.status(201).json({
      ok: true,
      channelId: channel.id,
      channelName,
      channelUrl: "https://discord.com/channels/" + guildId + "/" + channel.id,
      category
    });
  } catch (error) {
    console.error("Ticket creation error:", error);
    const status = error.status === 403 ? 502 : 500;
    return res.status(status).json({
      error: error.status === 403
        ? "El bot no tiene permisos suficientes. Necesita Administrar canales, Ver canales y Enviar mensajes."
        : "No se pudo crear el canal de ticket en Discord."
    });
  }
};
