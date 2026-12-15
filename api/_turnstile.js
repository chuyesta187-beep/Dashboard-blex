const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

module.exports = async function verifyTurnstile(token, req) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    const error = new Error("Falta configurar TURNSTILE_SECRET_KEY en las variables de Vercel.");
    error.status = 503;
    throw error;
  }
  if (typeof token !== "string" || !token.trim()) {
    const error = new Error("Completa la verificación de seguridad para continuar.");
    error.status = 400;
    throw error;
  }

  const params = new URLSearchParams({ secret, response: token.trim() });
  const forwarded = req?.headers?.["x-forwarded-for"];
  const remoteip = typeof forwarded === "string" ? forwarded.split(",")[0].trim() : "";
  if (remoteip) params.set("remoteip", remoteip);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
      signal: controller.signal
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success !== true) {
      const error = new Error("La verificación de Cloudflare no fue válida. Inténtalo de nuevo.");
      error.status = 400;
      throw error;
    }
    return true;
  } catch (error) {
    if (error.status) throw error;
    const failure = new Error("No se pudo comprobar la verificación de Cloudflare. Inténtalo de nuevo.");
    failure.status = 502;
    throw failure;
  } finally {
    clearTimeout(timeout);
  }
};
