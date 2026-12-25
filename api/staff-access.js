module.exports = async function handler(req, res) {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ authorized: false }); }
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const discordToken = String(req.body && req.body.discordToken || "");
  if (!botToken || !discordToken) return res.status(400).json({ authorized: false, error: "Sesión de Discord incompleta." });
  try {
    const meResponse = await fetch("https://discord.com/api/v10/users/@me", { headers: { Authorization: "Bearer " + discordToken } });
    const me = await meResponse.json().catch(() => ({}));
    if (!meResponse.ok || !/^\d{17,20}$/.test(String(me.id || ""))) return res.status(401).json({ authorized: false });
    const officialGuild = "1585537848503832600";
    const officialRole = "1585561020431339590";
    const reviewGuild = "1585938662984781838";
    const reviewRole = "1585940692633657434";
    const headers = { Authorization: "Bot " + botToken };
    const memberResponse = await fetch("https://discord.com/api/v10/guilds/" + officialGuild + "/members/" + me.id, { headers });
    if (memberResponse.status === 404) return res.status(200).json({ authorized: false });
    if (!memberResponse.ok) return res.status(502).json({ authorized: false, error: "No se pudo consultar el servidor oficial." });
    const member = await memberResponse.json();
    if (!Array.isArray(member.roles) || !member.roles.includes(officialRole)) return res.status(200).json({ authorized: false });
    const reviewResponse = await fetch("https://discord.com/api/v10/guilds/" + reviewGuild + "/members/" + me.id, { headers });
    if (reviewResponse.status === 404) return res.status(200).json({ authorized: true, roleSynced: false, error: "El usuario no está en el servidor de revisión." });
    if (!reviewResponse.ok) return res.status(502).json({ authorized: false, error: "No se pudo consultar el servidor de revisión." });
    const reviewMember = await reviewResponse.json();
    const roles = Array.isArray(reviewMember.roles) ? reviewMember.roles : [];
    if (!roles.includes(reviewRole)) {
      const put = await fetch("https://discord.com/api/v10/guilds/" + reviewGuild + "/members/" + me.id, {
        method: "PATCH", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ roles: [...roles, reviewRole] })
      });
      if (!put.ok) return res.status(502).json({ authorized: true, roleSynced: false, error: "No se pudo asignar el rol de revisión. Comprueba la jerarquía de roles de Bottz." });
    }
    return res.status(200).json({ authorized: true, roleSynced: true });
  } catch (error) { return res.status(502).json({ authorized: false, error: "Error al verificar los roles en Discord." }); }
};