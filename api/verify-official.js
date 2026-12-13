const crypto = require("node:crypto");

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });

  const { email, password } = req.body || {};
  const officialEmail = String(process.env.HALO_OWNER_EMAIL || "halosstm@gmail.com").trim().toLowerCase();
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!officialEmail || normalized !== officialEmail) {
    return res.status(403).json({ error: "Este acceso está reservado al correo oficial de Haloia." });
  }
  if (!process.env.CODE_SECRET || !process.env.HALO_OFFICIAL_PASSWORD) {
    return res.status(503).json({ error: "El acceso oficial todavía no está configurado en el servidor." });
  }
  if (typeof password !== "string" || !safeEqual(password, process.env.HALO_OFFICIAL_PASSWORD)) {
    return res.status(401).json({ error: "La contraseña es incorrecta." });
  }

  const payload = Buffer.from(JSON.stringify({
    email: normalized,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.CODE_SECRET)
    .update(payload).digest("base64url");

  res.setHeader("Set-Cookie", [
    "halo_verify=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0",
    "halo_access=" + payload + "." + signature + "; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=2592000"
  ]);
  return res.status(200).json({ verified: true, message: "Acceso oficial confirmado." });
};
