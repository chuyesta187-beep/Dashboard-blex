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
    const authResponse = await fetch(supabaseUrl.replace(/\\/$/, "") + "/auth/v1/user", {
      headers: { apikey: anonKey, Authorization: "Bearer " + accessToken }
    });
    const user = await authResponse.json().catch(() => ({}));
    if (!authResponse.ok || !user.id) return res.status(401).json({ authorized: false, error: "Tu sesión ha caducado. Vuelve a entrar con Discord." });
    const identity = Array.isArray(user.identities) ? user.identities.find(item => item.provider === "discord") : null;
    const identityData = identity?.identity_data || {};
    const discordId = user.user_metadata?.provider_id || user.user_metadata?.discord_id || user.user_metadata?.sub || user.user_metadata?.id || identityData.provider_id || identityData.discord_id || identityData.sub || identityData.id || identity?.id;
    if (!/^\\d{17,20}$/.test(String(discordId || ""))) {
      return res.status(403).json({ authorized: false, code: "DISCORD_ID_MISSING", error: "Supabase no entregó un ID válido de Discord para esta sesión." });
    }
    const staffServers = [
      { guild: "1585537848503832600", role: "1585561020431339590" },
      { guild: "1585938662984781838", role: "1585940692633657434" }
    ];
    const checks = await Promise.all(staffServers.map(async ({ guild, role }) => {
      const response = await fetch("https://discord.com/api/v10/guilds/" + guild + "/members/" + discordId, {
        headers: { Authorization: "Bot " + botToken }
      });
      if (response.status === 404) return { guild, status: 404, member: false, hasRole: false };
      if (!response.ok) return { guild, status: response.status, member: false, hasRole: false };
      const member = await response.json();
      return { guild, status: response.status, member: true, hasRole: Array.isArray(member.roles) && member.roles.includes(role) };
    }));
    const authorized = checks.some(check => check.hasRole);
    const error = authorized ? undefined : checks.every(check => check.status === 404)
      ? "La cuenta no aparece como miembro en ninguno de los dos servidores."
      : checks.some(check => check.status === 401 || check.status === 403)
        ? "Discord rechazó la consulta del bot. Revisa el token del bot."
        : checks.some(check => check.member)
          ? "El bot encontró tu cuenta, pero no detectó el rol Staff configurado."
          : "No se pudo comprobar la pertenencia a los servidores.";
    return res.status(200).json({
      authorized,
      checked: checks.length,
      memberFound: checks.some(check => check.member),
      diagnostics: checks.map(check => ({ guild: check.guild, status: check.status, member: check.member, hasRole: check.hasRole })),
      error
    });
  } catch (error) {
    console.error("staff-access:", error);
    return res.status(502).json({ authorized: false, error: "No se pudo consultar Discord. Comprueba que el bot Bottz esté dentro de los servidores Staff y que su token sea válido." });
  }
};
