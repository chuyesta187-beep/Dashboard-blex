const verifyTurnstile = require("./_turnstile");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
  try {
    await verifyTurnstile(req.body?.token, req);
    return res.status(200).json({ verified: true });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || "No se pudo verificar la solicitud." });
  }
};
