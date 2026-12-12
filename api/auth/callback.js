const crypto = require("crypto");

function cookies(header = "") {
  return Object.fromEntries(
    header.split(";").map(x => x.trim()).filter(Boolean).map(x => {
      const i = x.indexOf("=");
      return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))];
    })
  );
}

module.exports = async (req, res) => {
  const { DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI, SESSION_SECRET } = process.env;
  if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET || !DISCORD_REDIRECT_URI || !SESSION_SECRET) {
    return res.status(500).send("Faltan variables de entorno de Discord o SESSION_SECRET en Vercel.");
  }

  const { code, state, error } = req.query;
  if (error) return res.redirect("/");
  if (!code || !state || state !== cookies(req.headers.cookie).oauth_state) {
    return res.status(400).send("Solicitud inválida. Vuelve al inicio.");
  }

  try {
    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: DISCORD_CLIENT_ID,
        client_secret: DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: DISCORD_REDIRECT_URI
      })
    });

    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenData.access_token) throw new Error("Token OAuth inválido");

    const userResponse = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: "Bearer " + tokenData.access_token }
    });
    const discordUser = await userResponse.json();
    if (!userResponse.ok || !discordUser.id) throw new Error("No se pudo leer el perfil");

    // Discord Snowflake: permite calcular la fecha real de creación de la cuenta.
    const discordCreatedAt = Number((BigInt(discordUser.id) >> 22n) + 1420070400000n);
    const minimumAccountAge = 3 * 24 * 60 * 60 * 1000;
    const accountAge = Date.now() - discordCreatedAt;
    if (!Number.isFinite(discordCreatedAt) || accountAge < minimumAccountAge) {
      const remainingDays = Math.max(1, Math.ceil((minimumAccountAge - accountAge) / (24 * 60 * 60 * 1000)));
      return res.redirect('/?discord_account_too_new=1&days_remaining=' + remainingDays);
    }

    const premiumType = Number(discordUser.premium_type || 0);
    const user = {
      id: discordUser.id,
      username: discordUser.username,
      global_name: discordUser.global_name,
      avatar: discordUser.avatar,
      premium_type: premiumType,
      hasNitro: [1, 2, 3].includes(premiumType)
    };

    const payload = Buffer.from(JSON.stringify({
      user,
      accessToken: tokenData.access_token,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000
    })).toString("base64url");
    const signature = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Set-Cookie", [
      `blex_session=${payload}.${signature}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800`,
      "oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"
    ]);
    return res.redirect("/");
  } catch (error) {
    console.error("Discord OAuth callback error:", error);
    return res.status(500).send("No se pudo iniciar sesión con Discord. Inténtalo de nuevo.");
  }
};
