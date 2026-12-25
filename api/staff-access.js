module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ authorized: false }); }
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const discordToken = String(req.body && req.body.discordToken || "");
  if (!botToken || !discordToken) return res.status(400).json({ authorized: false, error: "Sesión de Discord incompleta." });
  try {
    const meResponse = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: "Bearer " + discordToken } });
    const me = await meResponse.json().catch(() => ({}));
    if (!meResponse.ok || !/^\d{17,20}$/.test(String(me.id || ""))) return res.status(401).json({ authorized: false });
    const staffServers = [
      { guild: "1585537848503832600", role: "1585561020431339590" },
      { guild: "1585938662984781838", role: "1585940692633657434" }
    ];
    const checks = await Promise.all(staffServers.map(async ({ guild, role }) => {
      const response = await fetch("https://discord.com/api/v10/guilds/" + guild + "/members/" + me.id, {
        headers: { Authorization: "Bot " + botToken }
      });
      if (response.status === 404) return false;
      if (!response.ok) throw new Error("No se pudo comprobar el acceso Staff en Discord.");
      const member = await response.json();
      return Array.isArray(member.roles) && member.roles.includes(role);
    }));
    return res.status(200).json({ authorized: checks.some(Boolean) });
  } catch (error) {
    return res.status(502).json({ authorized: false, error: "Error al verificar el rol Staff en Discord." });
  }
};