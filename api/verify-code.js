const crypto = require("node:crypto");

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

  if (!process.env.CODE_SECRET)
    return res.status(503).json({ error: "El servicio de verificación todavía no está configurado. Falta la clave de seguridad en Vercel." });

  try {
    const cookies = (req.headers.cookie || "").split(";").map(v => v.trim());
    const item = cookies.find(v => v.startsWith("halo_verify="));
    if (!item) return res.status(400).json({ error: "Solicita un código nuevo para continuar." });

    const token = decodeURIComponent(item.slice("halo_verify=".length));
    const parts = token.split(".");
    if (parts.length !== 2) throw new Error("Invalid token");

    const [payload, signature] = parts;
    const expectedSignature = crypto.createHmac("sha256", process.env.CODE_SECRET)
      .update(payload).digest("base64url");
    if (!safeEqual(signature, expectedSignature)) throw new Error("Invalid signature");

    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.email !== normalized || !Number.isFinite(data.exp) || Date.now() > data.exp)
      return res.status(400).json({ error: "El código ha caducado o no corresponde a ese correo. Solicita uno nuevo." });

    const expectedCode = crypto.createHmac("sha256", process.env.CODE_SECRET)
      .update(normalized + ":" + code).digest("hex");
    if (!safeEqual(data.codeHash, expectedCode))
      return res.status(400).json({ error: "El código es incorrecto." });

    const accessPayload = Buffer.from(JSON.stringify({
      email: normalized,
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000
    })).toString("base64url");
    const accessSignature = crypto.createHmac("sha256", process.env.CODE_SECRET)
      .update(accessPayload).digest("base64url");
    res.setHeader("Set-Cookie", [
      "halo_verify=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0",
      "halo_access=" + accessPayload + "." + accessSignature + "; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=2592000"
    ]);
    return res.status(200).json({ verified: true, message: "Correo verificado correctamente." });
  } catch (error) {
    console.error("Halo verification error:", error.message);
    return res.status(400).json({ error: "No se pudo validar la solicitud. Pide un código nuevo." });
  }
};
