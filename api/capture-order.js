const PAYPAL_BASE = process.env.PAYPAL_MODE === "live"
  ? "https://api-m.paypal.com"
  : "https://api-m.sandbox.paypal.com";

async function getAccessToken() {
  const id = process.env.PAYPAL_CLIENT_ID;
  const secret = process.env.PAYPAL_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Falta configurar PayPal en Vercel.");
  const auth = Buffer.from(id + ":" + secret).toString("base64");
  const response = await fetch(PAYPAL_BASE + "/v1/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + auth,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("No se pudo conectar con PayPal.");
  return data.access_token;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
  const orderId = req.body && req.body.orderId;\n  const isCustomBadge = req.body && req.body.product === "custom_badge";
  if (typeof orderId !== "string" || !/^[A-Z0-9-]{8,}$/i.test(orderId))
    return res.status(400).json({ error: "Identificador de pago no válido." });
  try {
    const token = await getAccessToken();
    const response = await fetch(PAYPAL_BASE + "/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: "{}"
    });
    const data = await response.json();
    if (!response.ok) {
      console.error("PayPal capture:", JSON.stringify(data));
      return res.status(502).json({ error: "PayPal no pudo confirmar el pago." });
    }
    const expectedReference = isCustomBadge ? "halo_custom_badge" : "halo_access";\n    const expectedAmount = isCustomBadge ? "10.00" : "3.00";\n    const unit = (data.purchase_units || []).find(item => item.reference_id === expectedReference);
    const capture = unit && unit.payments && unit.payments.captures && unit.payments.captures[0];
    if (data.status !== "COMPLETED" || !capture || capture.status !== "COMPLETED" ||
        !capture.amount || capture.amount.currency_code !== "USD" || capture.amount.value !== "3.00") {
      return res.status(400).json({ error: "El pago no aparece como completado por USD 3.00." });
    }
    return res.status(200).json({ paid: true, product: isCustomBadge ? "custom_badge" : "halo_access", message: isCustomBadge ? "¡Pago confirmado! Gracias por comprar tu insignia personalizada de Haloia." : "¡Pago confirmado! Gracias por comprar el acceso anticipado de Haloia." });
  } catch (error) {
    console.error("Halo PayPal capture error:", error.message);
    return res.status(503).json({ error: error.message || "No se pudo confirmar el pago." });
  }
};
