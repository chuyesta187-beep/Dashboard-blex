const crypto = require("node:crypto");
const nodemailer = require("nodemailer");

function redisUrl(command) {
  return process.env.KV_REST_API_URL.replace(/\/$/, "") + command;
}
async function redis(command) {
  const response = await fetch(redisUrl(command), {
    headers: { Authorization: "Bearer " + process.env.KV_REST_API_TOKEN }
  });
  if (!response.ok) throw new Error("Storage unavailable");
  const data = await response.json();
  if (data.error) throw new Error("Storage command failed");
  return data.result;
}
function hashCode(email, code) {
  return crypto.createHmac("sha256", process.env.CODE_SECRET)
    .update(email + ":" + code).digest("hex");
}
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
  const { email } = req.body || {};
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized))
    return res.status(400).json({ error: "Ingresa un correo electrónico válido." });
  const required = ["GMAIL_USER","GMAIL_APP_PASSWORD","CODE_SECRET","KV_REST_API_URL","KV_REST_API_TOKEN"];
  if (required.some(k => !process.env[k]))
    return res.status(503).json({ error: "El servicio de verificación todavía no está configurado." });
  const key = crypto.createHash("sha256").update(normalized).digest("hex");
  try {
    const cooldown = await redis("/set/halo:cooldown:" + key + "/1?EX=60&NX");
    if (cooldown !== "OK") return res.status(429).json({ error: "Espera un minuto antes de solicitar otro código." });
    const code = String(crypto.randomInt(100000, 1000000));
    await redis("/set/halo:code:" + key + "/" + hashCode(normalized, code) + "?EX=600");
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, "") }
    });
    await transporter.sendMail({
      from: '"Halo.lol" <' + process.env.GMAIL_USER + '>',
      to: normalized,
      subject: "Tu código de verificación de Halo.lol",
      text: "Tu código de verificación de Halo.lol es: " + code + "\n\nCaduca en 10 minutos. Si no solicitaste este código, ignora este mensaje.",
      html: '<div style="font-family:Arial,sans-serif;background:#100b16;color:#fff;padding:28px;border-radius:16px"><h1 style="color:#f18ab2">Halo.lol</h1><p>Tu código de verificación es:</p><div style="font-size:32px;font-weight:bold;letter-spacing:9px;padding:18px 0">' + code + '</div><p style="color:#cbbdce">Caduca en 10 minutos. Si no solicitaste este código, ignora este mensaje.</p></div>'
    });
    return res.status(200).json({ message: "Código enviado. Revisa tu bandeja de entrada y spam." });
  } catch (error) {
    console.error("Halo mail error:", error.message);
    return res.status(500).json({ error: "No se pudo enviar el código. Revisa la configuración del correo e inténtalo de nuevo." });
  }
};
