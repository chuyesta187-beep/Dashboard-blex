module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método no permitido.", code: "METHOD_NOT_ALLOWED" });
  }

  const id = String((req.query && req.query.id) || "").trim();
  if (!/^\d{17,20}$/.test(id)) {
    return res.status(400).json({ error: "Introduce un Application ID válido de Discord.", code: "INVALID_ID" });
  }

  try {
    // El formulario recibe un Application ID, no un ID de usuario.
    // Discord documenta GET /applications/{id}/rpc como endpoint público sin autenticación.
    const response = await fetch(
      "https://discord.com/api/v10/applications/" + encodeURIComponent(id) + "/rpc",
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "Bottz Bot Directory"
        },
        signal: AbortSignal.timeout(10000)
      }
    );

    const raw = await response.text();
    let data = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = {};
    }

    if (!response.ok) {
      if (response.status === 404) {
        return res.status(404).json({
          error: "Discord no encuentra una aplicación pública con ese Application ID. Comprueba el número e inténtalo de nuevo.",
          code: "APPLICATION_NOT_FOUND"
        });
      }
      if (response.status === 401 || response.status === 403) {
        return res.status(502).json({
          error: "Discord no permitió consultar los datos públicos de esa aplicación.",
          code: "DISCORD_APPLICATION_FORBIDDEN"
        });
      }
      if (response.status === 429) {
        return res.status(429).json({
          error: "Discord está limitando las consultas. Espera un momento y vuelve a intentarlo.",
          code: "DISCORD_RATE_LIMIT"
        });
      }
      return res.status(502).json({
        error: "Discord respondió con un error (" + response.status + "). Inténtalo de nuevo más tarde.",
        code: "DISCORD_API_ERROR"
      });
    }

    const bot = data && data.bot && typeof data.bot === "object" ? data.bot : null;
    if (!data || !data.id || !bot) {
      return res.status(400).json({
        error: "La aplicación existe, pero Discord no devuelve un usuario de bot asociado. Comprueba que sea una aplicación de bot.",
        code: "APPLICATION_HAS_NO_BOT"
      });
    }

    const applicationId = String(data.id || id);
    const botAvatar = bot.avatar && bot.id
      ? "https://cdn.discordapp.com/avatars/" + encodeURIComponent(bot.id) + "/" + encodeURIComponent(bot.avatar) + ".png?size=128"
      : null;
    const applicationIcon = data.icon
      ? "https://cdn.discordapp.com/app-icons/" + encodeURIComponent(applicationId) + "/" + encodeURIComponent(data.icon) + ".png?size=128"
      : null;

    return res.status(200).json({
      id: applicationId,
      name: String(data.name || bot.global_name || bot.username || "Bot de Discord"),
      username: bot.username || null,
      avatar: botAvatar || applicationIcon,
      isBot: true
    });
  } catch (error) {
    const timedOut = error && (error.name === "TimeoutError" || error.name === "AbortError");
    return res.status(502).json({
      error: timedOut
        ? "Discord tardó demasiado en responder. Inténtalo de nuevo."
        : "Bottz no pudo conectar con Discord. Comprueba la conexión e inténtalo otra vez.",
      code: timedOut ? "DISCORD_TIMEOUT" : "DISCORD_CONNECTION_ERROR"
    });
  }
};
