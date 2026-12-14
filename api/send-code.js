const crypto = require("node:crypto");
const nodemailer = require("nodemailer");

function makeToken(email, code) {
  const payload = Buffer.from(JSON.stringify({
    email,
    codeHash: crypto.createHmac("sha256", process.env.CODE_SECRET)
      .update(email + ":" + code).digest("hex"),
    exp: Date.now() + 10 * 60 * 1000
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.CODE_SECRET)
    .update(payload).digest("base64url");
  return payload + "." + signature;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });

  const { email } = req.body || {};
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized))
    return res.status(400).json({ error: "Ingresa un correo electrónico válido." });

  const required = ["GMAIL_USER", "GMAIL_APP_PASSWORD", "CODE_SECRET"];
  if (required.some(k => !process.env[k]))
    return res.status(503).json({ error: "El servicio de verificación todavía no está configurado. Faltan las variables del correo o la clave de seguridad en Vercel." });

  const code = String(crypto.randomInt(100000, 1000000));
  try {
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: {
        user: process.env.GMAIL_USER.trim(),
        pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, "")
      }
    });

    await transporter.sendMail({
      from: '"Haloia" <' + process.env.GMAIL_USER + '>',
      to: normalized,
      subject: "Tu código de verificación de Haloia",
      text: "Tu código de verificación de Haloia es:\n\n" + code + "\n\nMantén pulsados los seis dígitos para seleccionarlos y copiarlos.\n\nCaduca en 10 minutos. Si no solicitaste este código, ignora este mensaje.",
      html: '<div style="font-family:Arial,sans-serif;background:#100b16;color:#fff;padding:28px;border-radius:16px"><h1 style="color:#f18ab2">Haloia</h1><p>Tu código de verificación es:</p><div style="display:inline-block;background:#261526;border:1px solid #9b4778;border-radius:12px;padding:18px 22px;margin:12px 0;font-size:34px;font-weight:bold;letter-spacing:8px;color:#ffffff;user-select:all;-webkit-user-select:all">' + code + '</div><p style="color:#f4c5d8;font-weight:bold">Para copiarlo: mantén pulsados los seis dígitos y selecciona «Copiar».</p><p style="color:#cbbdce">Caduca en 10 minutos. Si no solicitaste este código, ignora este mensaje.</p></div>'
    });

    const token = makeToken(normalized, code);
    res.setHeader("Set-Cookie", "halo_verify=" + token + "; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=600");
    return res.status(200).json({ message: "Código enviado. Revisa tu bandeja de entrada y spam." });
  } catch (error) {
    console.error("Halo mail error:", error.code || "UNKNOWN", error.message);
    const code = String(error.code || "");
    let message = "No se pudo enviar el código. Inténtalo de nuevo más tarde.";
    if (code === "EAUTH" || /authentication|credentials|username and password/i.test(error.message || "")) {
      message = "Gmail rechazó el acceso. Revisa GMAIL_USER y la contraseña de aplicación GMAIL_APP_PASSWORD en Vercel.";
    } else if (["ETIMEDOUT", "ESOCKET", "ECONNECTION", "ECONNRESET"].includes(code)) {
      message = "Haloia no pudo conectar con Gmail. La conexión SMTP agotó el tiempo de espera; inténtalo de nuevo.";
    } else if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
      message = "El servidor no pudo localizar Gmail. Revisa la conexión SMTP del despliegue.";
    }
    return res.status(500).json({ error: message });
  }
};
