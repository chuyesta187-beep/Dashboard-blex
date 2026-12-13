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
  try {
    const token = await getAccessToken();
    const response = await fetch(PAYPAL_BASE + "/v2/checkout/orders", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [{
          reference_id: "halo_access",
          description: "Acceso anticipado a Halo.lol",
          amount: { currency_code: "USD", value: "3.00" }
        }],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: "Halo.lol",
              user_action: "PAY_NOW",
              return_url: "https://haloia.vercel.app/?paypal=success",
              cancel_url: "https://haloia.vercel.app/?paypal=cancel"
            }
          }
        }
      })
    });
    const data = await response.json();
    if (!response.ok) {
      console.error("PayPal create order:", JSON.stringify(data));
      return res.status(502).json({ error: "PayPal no pudo crear el pago. Inténtalo de nuevo." });
    }
    const approval = (data.links || []).find(link => link.rel === "payer-action" || link.rel === "approve");
    if (!approval) return res.status(502).json({ error: "PayPal no devolvió el enlace de aprobación." });
    return res.status(200).json({ approvalUrl: approval.href });
  } catch (error) {
    console.error("Halo PayPal create error:", error.message);
    return res.status(503).json({ error: error.message || "El pago no está disponible." });
  }
};
