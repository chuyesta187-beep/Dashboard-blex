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
  if (!response.ok || !data.access_token) {
    console.error("PayPal OAuth error:", response.status, JSON.stringify(data));
    if (response.status === 401) throw new Error("PayPal rechazó las credenciales. Comprueba que Client ID y Secret sean de la misma app Sandbox.");
    throw new Error("PayPal no respondió correctamente al iniciar sesión. Inténtalo más tarde.");
  }
  return data.access_token;
}

function getVerifiedPayload(req) {
  if (!process.env.CODE_SECRET) return false;
  const cookies = (req.headers.cookie || "").split(";").map(v => v.trim());
  const item = cookies.find(v => v.startsWith("halo_access="));
  if (!item) return false;
  try {
    const token = decodeURIComponent(item.slice("halo_access=".length));
    const parts = token.split(".");
    if (parts.length !== 2) return false;
    const [payload, signature] = parts;
    const expected = require("node:crypto").createHmac("sha256", process.env.CODE_SECRET)
      .update(payload).digest("base64url");
    const a = Buffer.from(signature), b = Buffer.from(expected);
    if (a.length !== b.length || !require("node:crypto").timingSafeEqual(a, b)) return false;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof data.email === "string" && Number.isFinite(data.exp) && Date.now() < data.exp ? data : null;
  } catch (_) { return null; }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
  const verified = getVerifiedPayload(req);
  if (!verified) return res.status(401).json({ error: "Verifica tu correo para continuar. Si ya lo verificaste, vuelve a solicitar un código." });
  const product = req.body && req.body.product;\n  const isCustomBadge = product === "custom_badge";\n  const officialEmail = String(process.env.GMAIL_USER || "").trim().toLowerCase();
  if (officialEmail && verified.email.trim().toLowerCase() === officialEmail) {
    return res.status(200).json({ officialAccess: true, message: "Tu acceso oficial está activo. No necesitas pagar." });
  }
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
          reference_id: isCustomBadge ? "halo_custom_badge" : "halo_access",
          description: isCustomBadge ? "Insignia personalizada de Haloia" : "Acceso anticipado a Haloia",
          amount: { currency_code: "USD", value: isCustomBadge ? "10.00" : "3.00" }
        }],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: "Haloia",
              user_action: "PAY_NOW",
              return_url: isCustomBadge ? "https://haloia.vercel.app/?paypal=badge_success" : "https://haloia.vercel.app/?paypal=success",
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
