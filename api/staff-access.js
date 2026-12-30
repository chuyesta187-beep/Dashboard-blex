module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ authorized: false }); }
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const accessToken = String(req.body && req.body.accessToken || "");
  if (!botToken || !supabaseUrl || !anonKey || !accessToken) {
    return res.status(400).json({ authorized: false, error: "Falta la sesión o la configuración necesaria para comprobar Staff." });
  }
  try {
    const authResponse = await fetch(supabaseUrl.replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + accessToken }
    });
    const user = await authResponse.json().catch(() => ({}));
    if (!authResponse.ok || !user.id) return res.status(401).json({ authorized: false, error: "Tu sesión ha caducado. Vuelve a iniciar sesión con Discord." });
    const identity = Array.isArray(user.identities) ? user.identities.find(item => item.provider === "discord") : null;
    const identityData = identity?.identity_data || {};
    // Supabase puede guardar el ID de Discord en distintos campos según la versión del proveedor.
    const discordId = user.user_metadata?.provider_id || user.user_metadata?.sub || identityData.provider_id || identityData.sub || identity?.id;
    if (!/^\d{17,20}$/.test(String(discordId || ""))) {
      return res.status(403).json({ authorized: false, error: "No se pudo identificar tu cuenta de Discord. Cierra sesión y vuelve a entrar." });
    }
    const staffServers = [
      { guild: "1585537848503832600", role: "1585561020431339590" },
      { guild: "1585938662984781838", role: "1585940692633657434" }
    ];
    const checks = await Promise.all(staffServers.map(async ({ guild, role }) => {
      const response = await fetch("https://discord.com/api/v10/guilds/" + guild + "/members/" + discordId, {
        headers: { Authorization: "Bot " + botToken }
      });
      if (response.status === 404) return { member: false, hasRole: false };
      if (!response.ok) throw new Error("Discord respondió " + response.status + " al comprobar el servidor " + guild + ".");
      const member = await response.json();
      return { member: true, hasRole: Array.isArray(member.roles) && member.roles.includes(role) };
    }));
    return res.status(200).json({ authorized: checks.some(check => check.hasRole), checked: checks.length, memberFound: checks.some(check => check.member) });
  } catch (error) {
    console.error("staff-access:", error);
    return res.status(502).json({ authorized: false, error: "No se pudo consultar Discord. Comprueba que el bot Bottz esté dentro de los servidores Staff y que su token sea válido." });
  }
};
