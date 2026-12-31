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

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || !token.trim()) {
    return res.status(503).json({
      error: "Falta configurar DISCORD_BOT_TOKEN en Vercel. No necesitas iniciar sesión otra vez.",
      code: "BOT_TOKEN_MISSING"
    });
  }

  try {
    const response = await fetch("https://discord.com/api/v10/users/" + encodeURIComponent(id), {
      method: "GET",
      headers: {
        Authorization: "Bot " + token.trim(),
        Accept: "application/json",
        "User-Agent": "Bottz Bot Directory"
      },
      signal: AbortSignal.timeout(10000)
    });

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
          error: "Discord no encuentra una cuenta de bot con ese ID. Comprueba que copiaste el Application ID correcto.",
          code: "DISCORD_USER_NOT_FOUND"
        });
      }
      if (response.status === 401) {
        return res.status(503).json({
          error: "Discord rechazó el token de Bottz. Revisa DISCORD_BOT_TOKEN en las variables de Vercel.",
          code: "DISCORD_TOKEN_INVALID"
        });
      }
      if (response.status === 403) {
        return res.status(502).json({
          error: "Discord no permitió consultar esa cuenta. Comprueba que el ID corresponde al bot y vuelve a intentarlo.",
          code: "DISCORD_FORBIDDEN"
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

    if (!data || data.bot !== true) {
      return res.status(400).json({
        error: "Ese ID existe, pero Discord no lo identifica como una cuenta de bot. Usa el Application ID del bot.",
        code: "NOT_A_BOT"
      });
    }

    const avatar = data.avatar
      ? "https://cdn.discordapp.com/avatars/" + data.id + "/" + data.avatar + ".png?size=128"
      : null;

    return res.status(200).json({
      id: String(data.id || id),
      name: data.global_name || data.username || "Discord Bot",
      username: data.username || null,
      avatar,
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
