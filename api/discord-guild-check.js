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
    const headers = { Authorization: "Bot " + botToken };
    const identityResponse = await fetch("https://discord.com/api/v10/users/@me", { headers });
    const identity = await identityResponse.json().catch(() => ({}));

    if (identityResponse.status === 401) {
      return res.status(503).json({
        success: false,
        code: "BOT_TOKEN_INVALID",
        error: "El token DISCORD_BOT_TOKEN de Vercel no es válido."
      });
    }
    if (!identityResponse.ok || !identity.id) {
      return res.status(502).json({
        success: false,
        code: "BOT_IDENTITY_ERROR",
        error: "Bottz no pudo identificar el bot usando DISCORD_BOT_TOKEN."
      });
    }
    if (identity.id !== "1582263248818802871") {
      return res.status(503).json({
        success: false,
        code: "BOT_TOKEN_MISMATCH",
        error: "DISCORD_BOT_TOKEN pertenece a otro bot (ID detectado: " + identity.id + "). Debe pertenecer a Bottz (1582263248818802871)."
      });
    }

    const response = await fetch("https://discord.com/api/v10/guilds/" + guildId + "?with_counts=true", { headers });
    const guild = await response.json().catch(() => ({}));

    if (response.status === 404) {
      return res.status(200).json({
        success: false,
        code: "BOT_NOT_IN_GUILD",
        error: "Discord confirma que el bot Bottz (1582263248818802871) no está dentro de este servidor."
      });
    }
    if (response.status === 403) {
      return res.status(502).json({
        success: false,
        code: "DISCORD_FORBIDDEN",
        error: "Discord rechazó la consulta del servidor aunque el token de Bottz es válido."
      });
    }
    if (!response.ok) {
      return res.status(502).json({
        success: false,
        code: "DISCORD_API_ERROR",
        error: "Discord respondió HTTP " + response.status + " al consultar el servidor."
      });
    }
    if (!Number.isInteger(guild.nsfw_level)) {
      return res.status(502).json({
        success: false,
        code: "NSFW_LEVEL_MISSING",
        error: "Discord respondió, pero no incluyó el nivel NSFW del servidor."
      });
    }

    return res.status(200).json({
      success: true,
      bot_id: identity.id,
      nsfw_level: guild.nsfw_level,
      approximate_member_count: guild.approximate_member_count
    });
  } catch (error) {
    return res.status(502).json({ success: false, error: "No se pudo conectar con Discord." });
  }
};
