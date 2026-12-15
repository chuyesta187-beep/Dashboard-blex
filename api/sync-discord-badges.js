const GUILD_ID = "1581511619056377929";
const OWNER_DISCORD_ID = "1574644219820253266";
const ROLE_BADGES = {
  "1582268110851809360": "owner",
  "1582268112147849370": "staff",
  "1582268116053008546": "helper",
  "1582268118162735126": "bug",
  "1582268120016494592": "discord",
  "1582268121224445972": "premium",
  "1582268122931527820": "verified",
  "1582268142909005984": "gifter",
  "1582268144255377418": "image_host",
  "1582268145324785755": "domain_legend",
  "1582268147304497372": "og",
  "1582268153193562192": "old_year",
  "1582268155462684793": "booster",
  "1582268159556067478": "million",
  "1582268176870416425": "winner",
  "1582268179579805777": "second",
  "1582268182113161276": "third",
  "1582272519442927689": "donor"
};

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });

  const supabaseUrl = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const botToken = process.env.DISCORD_BOT_TOKEN || process.env.DISCORD_TOKEN;
  const missingEnv = [
    ["SUPABASE_URL", supabaseUrl],
    ["SUPABASE_ANON_KEY", anonKey],
    ["SUPABASE_SERVICE_ROLE_KEY", serviceKey],
    ["DISCORD_BOT_TOKEN o DISCORD_TOKEN", botToken]
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missingEnv.length) {
    return res.status(503).json({ error: "Faltan variables de entorno: " + missingEnv.join(", ") + ". Configúralas en Vercel y vuelve a desplegar." });
  }

  const authorization = req.headers.authorization || "";
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!accessToken) return res.status(401).json({ error: "Inicia sesión para sincronizar tus insignias." });

  try {
    const userResponse = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + accessToken }
    });
    const user = await userResponse.json().catch(() => ({}));
    if (!userResponse.ok || !user.id) return res.status(401).json({ error: "Tu sesión no es válida. Vuelve a iniciar sesión." });

    const discordIdentity = (Array.isArray(user.identities) ? user.identities : [])
      .find(identity => String(identity.provider || "").toLowerCase() === "discord");
    const discordId = String(
      discordIdentity?.identity_data?.sub ||
      discordIdentity?.identity_data?.id ||
      discordIdentity?.identity_data?.user_id ||
      discordIdentity?.identity_data?.provider_id ||
      discordIdentity?.provider_id ||
      discordIdentity?.id ||
      user.app_metadata?.provider_id ||
      user.user_metadata?.provider_id ||
      user.user_metadata?.sub ||
      ""
    );
    if (!/^\d{17,20}$/.test(discordId)) {
      return res.status(400).json({ error: "Primero inicia sesión o vincula tu cuenta de Discord en Haloia." });
    }

    const memberResponse = await fetch(
      "https://discord.com/api/v10/guilds/" + GUILD_ID + "/members/" + discordId,
      { headers: { Authorization: "Bot " + botToken } }
    );
    let roleBadges = [];
    if (memberResponse.status !== 404) {
      if (!memberResponse.ok) {
        const details = await memberResponse.json().catch(() => ({}));
        throw new Error(details.message || "Discord no pudo comprobar tus roles. Verifica que el bot esté en el servidor.");
      }
      const member = await memberResponse.json();
      const roleSet = new Set(Array.isArray(member.roles) ? member.roles : []);
      roleBadges = [...new Set(Object.entries(ROLE_BADGES)
        .filter(([roleId]) => roleSet.has(roleId))
        .map(([, badge]) => badge))];
    }

    const isOwner = discordId === OWNER_DISCORD_ID;
    if (isOwner && !roleBadges.includes("owner")) roleBadges.push("owner");

    const adminResponse = await fetch(supabaseUrl + "/auth/v1/admin/users/" + user.id, {
      method: "PUT",
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        app_metadata: {
          ...(user.app_metadata || {}),
          haloia_discord_role_badges: roleBadges,
          haloia_owner: isOwner,
          haloia_discord_roles_synced_at: new Date().toISOString()
        },
        user_metadata: {
          ...(user.user_metadata || {}),
          haloia_equipped_badges: (Array.isArray(user.user_metadata?.haloia_equipped_badges) ? user.user_metadata.haloia_equipped_badges : [])
            .filter(badge => roleBadges.includes(badge) || (Array.isArray(user.user_metadata?.haloia_badges) && user.user_metadata.haloia_badges.includes(badge)) || !Object.values(ROLE_BADGES).includes(badge))
        }
      })
    });
    const updated = await adminResponse.json().catch(() => ({}));
    if (!adminResponse.ok) throw new Error(updated.msg || updated.message || "No se pudieron guardar las insignias sincronizadas.");

    return res.status(200).json({
      synced: true,
      badges: roleBadges,
      owner: isOwner,
      message: "Insignias sincronizadas correctamente."
    });
  } catch (error) {
    console.error("Haloia Discord badge sync:", error.message);
    return res.status(502).json({ error: error.message || "No se pudo sincronizar con Discord." });
  }
};
