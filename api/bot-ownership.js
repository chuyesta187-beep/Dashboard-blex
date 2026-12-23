module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método no permitido." });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const authHeader = req.headers.authorization || "";
  const supabaseToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const body = req.body || {};
  const botId = String(body.botId || "").trim();
  const providerToken = typeof body.providerToken === "string" ? body.providerToken.trim() : "";

  if (!supabaseUrl || !anonKey) return res.status(503).json({ error: "La autenticación de Bottz no está configurada." });
  if (!supabaseToken || !providerToken || !/^\d{17,20}$/.test(botId)) {
    return res.status(400).json({ error: "Faltan datos para verificar la propiedad." });
  }

  try {
    const userResponse = await fetch(supabaseUrl.replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + supabaseToken }
    });
    if (!userResponse.ok) return res.status(401).json({ error: "Tu sesión de Bottz caducó. Inicia sesión otra vez." });
    const user = await userResponse.json();

    const discordResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: "Bearer " + providerToken }
    });
    if (!discordResponse.ok) return res.status(401).json({ error: "Discord no confirmó tu cuenta. Vuelve a autorizar Bottz." });
    const discordUser = await discordResponse.json();

    // Supabase identity.user_id es el UUID interno de Supabase, no el ID de Discord.
    // provider_id contiene el identificador de la cuenta en el proveedor OAuth.
    const linked = Array.isArray(user.identities) && user.identities.some(identity => {
      if (identity.provider !== "discord") return false;
      const identityData = identity.identity_data || {};
      const discordIds = [
        identity.provider_id,
        identityData.sub,
        identityData.provider_id,
        identityData.id
      ].filter(value => value !== null && value !== undefined).map(String);
      return discordIds.includes(String(discordUser.id));
    });
    if (!linked) return res.status(403).json({ error: "La cuenta de Discord no coincide con la vinculada a Bottz." });

    const check = await fetch("https://discord.com/api/v10/applications/" + encodeURIComponent(botId) + "/entitlements?limit=1", {
      headers: { Authorization: "Bearer " + providerToken, Accept: "application/json" },
      signal: AbortSignal.timeout(12000)
    });
    if (check.ok) return res.status(200).json({ verified: true, botId });
    if (check.status === 403 || check.status === 404) {
      return res.status(200).json({ verified: false, error: "Discord confirmó que tu cuenta no tiene permisos para gestionar esta aplicación." });
    }
    if (check.status === 401) {
      return res.status(400).json({ error: "Discord no concedió el permiso de verificación. Acepta el permiso solicitado y vuelve a intentarlo." });
    }
    if (check.status === 429) return res.status(429).json({ error: "Discord está limitando las verificaciones. Espera un momento." });
    return res.status(502).json({ error: "Discord respondió con un error al comprobar la propiedad. Inténtalo más tarde." });
  } catch (error) {
    return res.status(502).json({ error: "No se pudo conectar con Discord para verificar la propiedad." });
  }
};
