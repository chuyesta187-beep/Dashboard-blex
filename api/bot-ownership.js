const crypto = require("crypto");

function json(res, status, body) {
  return res.status(status).json(body);
}

function sign(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return encoded + "." + signature;
}

function readSigned(token, secret) {
  if (typeof token !== "string" || token.length > 3000) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest();
  let received;
  try { received = Buffer.from(parts[1], "base64url"); } catch { return null; }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) return null;
  try { return JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); } catch { return null; }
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
  // Reutilizamos el secreto del servidor ya configurado; nunca se expone al navegador.
  const signingSecret = process.env.DISCORD_BOT_TOKEN;
  if (!supabaseUrl || !anonKey || !signingSecret) {
    return json(res, 503, { error: "La verificación de Bottz no está configurada." });
  }

  const user = await getUser(req, supabaseUrl, anonKey).catch(() => null);
  if (!user) return json(res, 401, { error: "Tu sesión de Bottz caducó. Inicia sesión otra vez." });

  const body = req.body || {};
  const action = String(body.action || "");
  const botId = String(body.botId || "").trim();
  if (!/^\d{17,20}$/.test(botId)) {
    return json(res, 400, { error: "Introduce un Application ID válido." });
  }

  if (action === "generate") {
    const code = "BOTTZ-" + crypto.randomBytes(4).toString("hex").toUpperCase().match(/.{1,4}/g).join("-");
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    const challengeToken = sign({ botId, userId: user.id, code, expiresAt, nonce: crypto.randomBytes(12).toString("hex") }, signingSecret);
    return json(res, 200, { code, challengeToken, expiresAt });
  }

  if (action !== "verify") return json(res, 400, { error: "Acción de verificación no válida." });

  const challenge = readSigned(body.challengeToken, signingSecret);
  if (!challenge || challenge.botId !== botId || challenge.userId !== user.id) {
    return json(res, 400, { error: "El código de verificación no es válido para esta cuenta o este bot. Genera uno nuevo." });
  }
  if (!Number.isFinite(challenge.expiresAt) || Date.now() > challenge.expiresAt) {
    return json(res, 410, { error: "El código ha caducado. Genera uno nuevo." });
  }

  const providerToken = typeof body.providerToken === "string" ? body.providerToken.trim() : "";
  if (!providerToken) return json(res, 400, { error: "Vuelve a iniciar sesión con Discord para comprobar la aplicación." });

  try {
    const discordUserResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: "Bearer " + providerToken },
      signal: AbortSignal.timeout(10000)
    });
    if (!discordUserResponse.ok) return json(res, 401, { error: "Discord no confirmó tu cuenta. Vuelve a iniciar sesión." });
    const discordUser = await discordUserResponse.json();
    if (!isLinkedDiscordIdentity(user, discordUser.id)) {
      return json(res, 403, { error: "La cuenta de Discord no coincide con la vinculada a Bottz." });
    }

    // Discord devuelve la aplicación solo cuando la cuenta autenticada tiene acceso a ella.
    const appResponse = await fetch("https://discord.com/api/v10/applications/" + encodeURIComponent(botId), {
      headers: { Authorization: "Bearer " + providerToken, Accept: "application/json" },
      signal: AbortSignal.timeout(12000)
    });
    if (appResponse.status === 403 || appResponse.status === 404) {
      return json(res, 200, { verified: false, error: "Discord no permitió acceder a esa aplicación con esta cuenta. Comprueba que has iniciado sesión con la cuenta propietaria o miembro del equipo." });
    }
    if (appResponse.status === 401) {
      return json(res, 401, { error: "Discord rechazó el permiso de acceso. Vuelve a iniciar sesión y autoriza Bottz." });
    }
    if (appResponse.status === 429) return json(res, 429, { error: "Discord está limitando las verificaciones. Espera un momento." });
    if (!appResponse.ok) return json(res, 502, { error: "Discord no pudo consultar la aplicación. Inténtalo de nuevo." });

    const application = await appResponse.json();
    if (String(application.id) !== botId) return json(res, 502, { error: "Discord devolvió una aplicación distinta. No se verificó." });
    const description = typeof application.description === "string" ? application.description : "";
    if (!description.includes(challenge.code)) {
      return json(res, 200, { verified: false, error: "Todavía no encontramos el código en la descripción de la aplicación. Comprueba que guardaste los cambios en Discord." });
    }

    return json(res, 200, { verified: true, botId, verifiedAt: new Date().toISOString() });
  } catch (error) {
    return json(res, 502, { error: "No se pudo conectar con Discord para comprobar el código. Inténtalo de nuevo." });
  }
};
