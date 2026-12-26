module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, TURNSTILE_SECRET_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY || !TURNSTILE_SECRET_KEY) {
    return res.status(503).json({ error: "Falta configurar Supabase o Cloudflare en Vercel." });
  }

  const body = req.body || {};
  const guildId = String(body.guild_id || "");
  const token = body.token;
  const accessToken = body.access_token;
  if (!/^\d{17,20}$/.test(guildId)) return res.status(400).json({ error: "ID de servidor no válido." });
  if (typeof token !== "string" || !token.trim()) return res.status(400).json({ error: "Completa la verificación de Cloudflare." });
  if (typeof accessToken !== "string" || !accessToken.trim()) return res.status(401).json({ error: "Inicia sesión con Discord para votar." });

  try {
    const verifyForm = new URLSearchParams({ secret: TURNSTILE_SECRET_KEY, response: token });
    const ip = req.headers["x-forwarded-for"] && req.headers["x-forwarded-for"].split(",")[0].trim();
    if (ip) verifyForm.set("remoteip", ip);
    const verifyResponse = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: verifyForm
    });
    const verification = await verifyResponse.json();
    const allowedHosts = ["bottz.vercel.app", "bottz.lol", "www.bottz.lol"];
    if (!verifyResponse.ok || !verification.success || !allowedHosts.includes(verification.hostname)) {
      return res.status(400).json({ error: "Cloudflare no aceptó la verificación. Inténtalo otra vez." });
    }

    const userResponse = await fetch(SUPABASE_URL.replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: "Bearer " + accessToken }
    });
    if (!userResponse.ok) return res.status(401).json({ error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
    const user = await userResponse.json();
    if (!user || !user.id) return res.status(401).json({ error: "No se pudo validar tu cuenta." });

    const voteResponse = await fetch(SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/rpc/server_cast_vote", {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: "Bearer " + SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ p_guild_id: guildId, p_user_id: user.id })
    });
    const raw = await voteResponse.text();
    let result;
    try { result = JSON.parse(raw); } catch { result = null; }
    if (!voteResponse.ok) {
      return res.status(400).json({ error: typeof result?.message === "string" ? result.message : (typeof result?.details === "string" ? result.details : "No se pudo registrar el voto. Comprueba que hayas ejecutado el SQL de votaciones.") });
    }
    const row = Array.isArray(result) ? result[0] : result;
    return res.status(200).json({
      status: row?.result_status || "success",
      vote_count: Number(row?.vote_count) || 0,
      seconds_remaining: Number(row?.seconds_remaining) || 0
    });
  } catch (error) {
    return res.status(502).json({ error: "No se pudo completar la votación. Inténtalo de nuevo." });
  }
};
