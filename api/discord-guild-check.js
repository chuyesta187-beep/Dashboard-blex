module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const botToken = process.env.DISCORD_BOT_TOKEN;
  if (!botToken) {
    return res.status(503).json({ success: false, error: "Falta DISCORD_BOT_TOKEN en Vercel." });
  }

  const guildId = String(req.body && req.body.guildId || "");
  if (!/^\d{17,20}$/.test(guildId)) {
    return res.status(400).json({ success: false, error: "El ID del servidor no es válido." });
  }

  try {
    const response = await fetch("https://discord.com/api/v10/guilds/" + guildId + "?with_counts=true", {
      headers: { Authorization: "Bot " + botToken }
    });
    const guild = await response.json().catch(() => ({}));

    if (response.status === 404) {
      return res.status(200).json({
        success: false,
        code: "BOT_NOT_IN_GUILD",
        error: "Bottz todavía no está añadido a este servidor."
      });
    }
    if (response.status === 403) {
      return res.status(502).json({
        success: false,
        code: "DISCORD_FORBIDDEN",
        error: "Discord rechazó la consulta del servidor. Comprueba que el bot Bottz tenga acceso."
      });
    }
    if (!response.ok) {
      return res.status(502).json({ success: false, error: "Discord no permitió consultar los datos del servidor." });
    }
    if (!Number.isInteger(guild.nsfw_level)) {
      return res.status(502).json({ success: false, error: "Discord no devolvió el nivel NSFW del servidor." });
    }

    return res.status(200).json({
      success: true,
      nsfw_level: guild.nsfw_level,
      approximate_member_count: guild.approximate_member_count
    });
  } catch (error) {
    return res.status(502).json({ success: false, error: "No se pudo conectar con Discord." });
  }
};
