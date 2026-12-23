module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const id = String(req.query && req.query.id || "").trim();
  if (!/^\d{17,20}$/.test(id)) {
    return res.status(400).json({ error: "Introduce un Application ID válido de Discord." });
  }
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) {
    return res.status(503).json({ error: "La comprobación de bots no está configurada." });
  }
  try {
    const response = await fetch("https://discord.com/api/v10/users/" + encodeURIComponent(id), {
      headers: { Authorization: "Bot " + token, Accept: "application/json" }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 404) return res.status(404).json({ error: "No encontramos un bot con ese ID en Discord." });
      if (response.status === 401 || response.status === 403) return res.status(502).json({ error: "Discord rechazó la consulta. Revisa el token del bot de Bottz." });
      return res.status(502).json({ error: "Discord no pudo comprobar este ID." });
    }
    if (data.bot !== true) return res.status(400).json({ error: "Este ID corresponde a una cuenta que no es un bot." });
    const avatar = data.avatar ? "https://cdn.discordapp.com/avatars/" + data.id + "/" + data.avatar + ".png?size=128" : null;
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ id: data.id, name: data.username || data.global_name || "Discord Bot", username: data.username || null, avatar, isBot: true });
  } catch (error) {
    return res.status(502).json({ error: "No se pudo conectar con Discord." });
  }
};