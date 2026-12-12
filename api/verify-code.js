const crypto = require("node:crypto");
async function redis(command) {
  const response = await fetch(process.env.KV_REST_API_URL.replace(/\/$/, "") + command, {
    headers: { Authorization: "Bearer " + process.env.KV_REST_API_TOKEN }
  });
  if (!response.ok) throw new Error("Storage unavailable");
  const data = await response.json();
  if (data.error) throw new Error("Storage command failed");
  return data.result;
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
  const { email, code } = req.body || {};
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) || typeof code !== "string" || !/^\d{6}$/.test(code))
    return res.status(400).json({ error: "Introduce un correo válido y un código de 6 dígitos." });
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN || !process.env.CODE_SECRET)
    return res.status(503).json({ error: "El servicio de verificación todavía no está configurado." });
  const key = crypto.createHash("sha256").update(normalized).digest("hex");
  try {
    const attempts = Number(await redis("/incr/halo:attempts:" + key));
    if (attempts === 1) await redis("/expire/halo:attempts:" + key + "/600");
    if (attempts > 8) return res.status(429).json({ error: "Demasiados intentos. Solicita un código nuevo más tarde." });
    const saved = await redis("/get/halo:code:" + key);
    if (!saved) return res.status(400).json({ error: "El código ha caducado o no existe. Solicita uno nuevo." });
    const expected = crypto.createHmac("sha256", process.env.CODE_SECRET)
      .update(normalized + ":" + code).digest("hex");
    if (!safeEqual(saved, expected)) return res.status(400).json({ error: "El código es incorrecto." });
    await redis("/del/halo:code:" + key);
    await redis("/del/halo:attempts:" + key);
    return res.status(200).json({ verified: true, message: "Correo verificado correctamente." });
  } catch (error) {
    console.error("Halo verification error:", error.message);
    return res.status(500).json({ error: "No se pudo verificar el código. Inténtalo de nuevo." });
  }
};
