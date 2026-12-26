module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return res.status(503).json({ success: false, error: "Falta TURNSTILE_SECRET_KEY en Vercel." });
  const token = req.body && req.body.token;
  if (typeof token !== "string" || !token.trim()) {
    return res.status(400).json({ success: false, error: "Falta el token de Cloudflare." });
  }
  try {
    const form = new URLSearchParams({ secret, response: token });
    const ip = req.headers["x-forwarded-for"] && req.headers["x-forwarded-for"].split(",")[0].trim();
    if (ip) form.set("remoteip", ip);
    const upstream = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form
    });
    const result = await upstream.json();
    if (!upstream.ok || !result.success) {
      return res.status(400).json({ success: false, error: "Cloudflare rechazó la verificación. Inténtalo otra vez." });
    }
    if (!["bottz.vercel.app", "bottz.lol", "www.bottz.lol"].includes(result.hostname)) {
      return res.status(400).json({ success: false, error: "La verificación se realizó desde un dominio no autorizado. Abre Bottz desde su dirección oficial e inténtalo de nuevo." });
    }
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(502).json({ success: false, error: "No se pudo contactar con Cloudflare." });
  }
};
