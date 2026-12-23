async function json(res, status, body) {
  return res.status(status).json(body);
}

async function getUser(req, supabaseUrl, anonKey) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return null;
  const response = await fetch(supabaseUrl.replace(/\/$/, "") + "/auth/v1/user", {
    headers: { apikey: anonKey, Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(10000)
  });
  return response.ok ? response.json() : null;
}

function isLinkedDiscordIdentity(user, discordId) {
  return Array.isArray(user.identities) && user.identities.some(identity => {
    if (identity.provider !== "discord") return false;
    const data = identity.identity_data || {};
    return [identity.provider_id, data.sub, data.provider_id, data.id]
      .filter(value => value !== null && value !== undefined)
      .map(String)
      .includes(String(discordId));
  });
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "Método no permitido." });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    return json(res, 503, { error: "La verificación de Bottz no está configurada." });
  }

  const user = await getUser(req, supabaseUrl, anonKey).catch(() => null);
  if (!user) return json(res, 401, { error: "Tu sesión de Bottz caducó. Inicia sesión otra vez." });

  const body = req.body || {};
  if (String(body.action || "") !== "verify") {
    return json(res, 400, { error: "Acción de verificación no válida." });
  }

  const botId = String(body.botId || "").trim();
  if (!/^\d{17,20}$/.test(botId)) {
    return json(res, 400, { error: "Introduce un Application ID válido." });
  }

  const providerToken = typeof body.providerToken === "string" ? body.providerToken.trim() : "";
  if (!providerToken) {
    return json(res, 400, { error: "Discord no entregó el permiso necesario. Vuelve a iniciar sesión y autoriza Bottz." });
  }

  try {
    const discordUserResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: "Bearer " + providerToken },
      signal: AbortSignal.timeout(10000)
    });
    if (!discordUserResponse.ok) {
      return json(res, 401, { error: "Discord no confirmó tu cuenta. Cierra sesión en Bottz y vuelve a entrar." });
    }

    const discordUser = await discordUserResponse.json();
    if (!isLinkedDiscordIdentity(user, discordUser.id)) {
      return json(res, 403, { error: "La cuenta de Discord no coincide con la vinculada a Bottz." });
    }

    // Este endpoint solo permite consultar las aplicaciones a las que el usuario
    // autenticado tiene acceso. El scope applications.entitlements es obligatorio.
    const entitlementsResponse = await fetch(
      "https://discord.com/api/v10/applications/" + encodeURIComponent(botId) + "/entitlements?limit=1",
      {
        headers: { Authorization: "Bearer " + providerToken, Accept: "application/json" },
        signal: AbortSignal.timeout(12000)
      }
    );

    if (entitlementsResponse.status === 401) {
      return json(res, 401, {
        error: "Falta el permiso nuevo de Discord. Cierra sesión en Bottz y vuelve a entrar para autorizar «applications.entitlements»."
      });
    }
    if (entitlementsResponse.status === 403 || entitlementsResponse.status === 404) {
      return json(res, 200, {
        verified: false,
        error: "Discord no reconoce esta cuenta como propietaria o miembro del equipo de esa aplicación."
      });
    }
    if (entitlementsResponse.status === 429) {
      return json(res, 429, { error: "Discord está limitando las consultas. Espera un momento y vuelve a intentarlo." });
    }
    if (!entitlementsResponse.ok) {
      return json(res, 502, { error: "Discord no pudo comprobar los permisos de esta aplicación. Inténtalo de nuevo." });
    }

    const entitlements = await entitlementsResponse.json();
    if (!Array.isArray(entitlements)) {
      return json(res, 502, { error: "Discord devolvió una respuesta inesperada. No se verificó el bot." });
    }

    return json(res, 200, {
      verified: true,
      botId,
      verifiedAt: new Date().toISOString(),
      check: "discord_application_entitlements"
    });
  } catch (error) {
    return json(res, 502, { error: "No se pudo conectar con Discord para comprobar la propiedad. Inténtalo de nuevo." });
  }
};
