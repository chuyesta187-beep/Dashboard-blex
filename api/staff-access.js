module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ authorized: false }); }
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const discordToken = String(req.body && req.body.discordToken || "");
  if (!botToken || !discordToken) return res.status(400).json({ authorized: false, error: "Sesión de Discord incompleta." });
  try {
    const meResponse = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: "Bearer " + discordToken } });
    const me = await meResponse.json().catch(() => ({}));
    if (!meResponse.ok || !/^\\d{17,20}$/.test(String(me.id || ""))) return res.status(401).json({ authorized: false });
    const officialGuild = "1585537848503832600";
    const officialRole = "1585561020431339590";
    const memberResponse = await fetch("https://discord.com/api/v10/guilds/" + officialGuild + "/members/" + me.id, {
      headers: { Authorization: "Bot " + botToken }
    });
    if (memberResponse.status === 404) return res.status(200).json({ authorized: false });
    if (!memberResponse.ok) return res.status(502).json({ authorized: false, error: "No se pudo comprobar el rol Staff en el servidor oficial." });
    const member = await memberResponse.json();
    const authorized = Array.isArray(member.roles) && member.roles.includes(officialRole);
    return res.status(200).json({ authorized });
  } catch (error) {
    return res.status(502).json({ authorized: false, error: "Error al verificar el rol Staff en Discord." });
  }
};