const FOUNDER_ID = "1574644219820253266";

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return res.status(503).json({ error: "El perfil del equipo no está disponible en este momento." });

  try {
    const response = await fetch("https://discord.com/api/users/" + FOUNDER_ID, {
      headers: { Authorization: "Bot " + token }
    });
    if (!response.ok) throw new Error("Discord no pudo devolver el perfil del fundador.");
    const user = await response.json();
    return res.status(200).json({
      staff: [{
        id: FOUNDER_ID,
        username: user.username,
        globalName: user.global_name || null,
        avatar: user.avatar || null,
        role: "FOUNDER"
      }]
    });
  } catch (error) {
    console.error("Staff profile error:", error);
    return res.status(502).json({ error: "No se pudo cargar el perfil del equipo." });
  }
};
