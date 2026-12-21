module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const guildId = "1539278510156152924";

  if (!supabaseUrl || !anonKey) {
    return res.status(503).json({ success: false, error: "Falta la configuración de Supabase en Vercel." });
  }
  if (!botToken) {
    return res.status(503).json({ success: false, error: "Falta configurar DISCORD_BOT_TOKEN en Vercel." });
  }

  const authHeader = req.headers.authorization || "";
  const supabaseToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const providerToken = req.body && req.body.providerToken;
  if (!supabaseToken || typeof providerToken !== "string" || !providerToken.trim()) {
    return res.status(400).json({ success: false, error: "La sesión de Discord ha caducado. Cierra sesión y vuelve a entrar." });
  }

  try {
    const userResponse = await fetch(supabaseUrl.replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + supabaseToken }
    });
    if (!userResponse.ok) {
      return res.status(401).json({ success: false, error: "La sesión de Bottz no es válida. Vuelve a iniciar sesión." });
    }
    const supabaseUser = await userResponse.json();

    const discordResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: "Bearer " + providerToken }
    });
    if (!discordResponse.ok) {
      return res.status(401).json({ success: false, error: "Discord no confirmó tu cuenta. Vuelve a iniciar sesión." });
    }
    const discordUser = await discordResponse.json();

    const identities = Array.isArray(supabaseUser.identities) ? supabaseUser.identities : [];
    const linkedDiscord = identities.some(identity =>
      identity.provider === "discord" &&
      String(identity.user_id || (identity.identity_data && identity.identity_data.sub) || "") === String(discordUser.id)
    );
    if (!linkedDiscord) {
      return res.status(403).json({ success: false, error: "La cuenta de Discord no coincide con la cuenta vinculada a Bottz." });
    }

    const joinResponse = await fetch("https://discord.com/api/v10/guilds/" + guildId + "/members/" + discordUser.id, {
      method: "PUT",
      headers: {
        Authorization: "Bot " + botToken,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ access_token: providerToken })
    });

    if (joinResponse.status === 201 || joinResponse.status === 204) {
      return res.status(200).json({ success: true, alreadyMember: joinResponse.status === 204 });
    }

    if (joinResponse.status === 403) {
      return res.status(403).json({ success: false, error: "El bot no tiene permiso para añadir miembros. Revisa que siga dentro del servidor y tenga los permisos necesarios." });
    }
    if (joinResponse.status === 404) {
      return res.status(404).json({ success: false, error: "No se encontró el servidor o el bot no tiene acceso a él." });
    }

    return res.status(502).json({ success: false, error: "Discord no pudo completar la unión. Inténtalo de nuevo." });
  } catch (error) {
    return res.status(502).json({ success: false, error: "No se pudo conectar con Discord." });
  }
};
