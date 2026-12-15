const crypto = require("node:crypto");

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

async function supabaseRequest(path, { method = "GET", body, admin = false } = {}) {
  const base = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!base || !serviceKey || !anonKey) {
    throw new Error("Falta configurar Supabase en Vercel (URL, anon key o service role key).");
  }
  const key = admin ? serviceKey : anonKey;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  let response;
  try {
  response = await fetch(base + path, {
    signal: controller.signal,
    method,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json"
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Supabase tardó demasiado en responder. Inténtalo de nuevo.");
    throw new Error("No se pudo conectar con Supabase. Comprueba la configuración del servidor.");
  } finally { clearTimeout(timeout); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.msg || data.message || data.error_description || data.error || "Supabase no pudo completar la autenticación.");
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function ensureUserExists(email, password) {
  try {
    return await supabaseRequest("/auth/v1/admin/users", {
      method: "POST",
      admin: true,
      body: {
        email,
        email_confirm: true,
        password
      }
    });
  } catch (error) {
    if (error.status !== 422 && !/already|registered|exists/i.test(error.message)) throw error;
    // La cuenta ya existe: generate_link la localizará por correo.
    return { user: null };

  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });

  const { email, code } = req.body || {};
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) || typeof code !== "string" || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "Introduce un correo válido y un código de 6 dígitos." });
  }
  if (password && (password.length < 8 || password.length > 72)) {
    return res.status(400).json({ error: "La contraseña de Haloia debe tener entre 8 y 72 caracteres." });
  }
  if (!process.env.CODE_SECRET) {
    return res.status(503).json({ error: "Falta la clave de seguridad del sistema de verificación en Vercel." });
  }

  try {
    const cookies = (req.headers.cookie || "").split(";").map(v => v.trim());
    const item = cookies.find(v => v.startsWith("halo_verify="));
    if (!item) return res.status(400).json({ error: "Solicita un código nuevo para continuar." });

    const token = decodeURIComponent(item.slice("halo_verify=".length));
    const parts = token.split(".");
    if (parts.length !== 2) throw new Error("Solicitud de verificación no válida.");

    const [payload, signature] = parts;
    const expectedSignature = crypto.createHmac("sha256", process.env.CODE_SECRET)
      .update(payload).digest("base64url");
    if (!safeEqual(signature, expectedSignature)) throw new Error("Solicitud de verificación no válida.");

    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.email !== normalized || !Number.isFinite(data.exp) || Date.now() > data.exp) {
      return res.status(400).json({ error: "El código ha caducado o no corresponde a ese correo. Solicita uno nuevo." });
    }

    const expectedCode = crypto.createHmac("sha256", process.env.CODE_SECRET)
      .update(normalized + ":" + code).digest("hex");
    if (!safeEqual(data.codeHash, expectedCode)) {
      return res.status(400).json({ error: "El código es incorrecto." });
    }

    // Las cuentas antiguas pueden verificar el correo y entrar sin crear contraseña.
    // Solo se permite el acceso sin contraseña si la cuenta ya existe en Supabase.
    if (password) {
      await ensureUserExists(normalized, password);
    } else {
      const users = await supabaseRequest("/auth/v1/admin/users?filter=" + encodeURIComponent(normalized), { admin: true });
      const existing = (users.users || []).find(user => String(user.email || "").toLowerCase() === normalized);
      if (!existing) {
        return res.status(400).json({ error: "Esta cuenta es nueva. Crea una contraseña de Haloia para registrarte." });
      }
    }

    // Genera un enlace interno (no se envía por correo) y lo canjea por una sesión Supabase.
    const link = await supabaseRequest("/auth/v1/admin/generate_link", {
      method: "POST",
      admin: true,
      body: { type: "magiclink", email: normalized }
    });
    const tokenHash = link.hashed_token || link.properties?.hashed_token;
    if (!tokenHash) throw new Error("Supabase no devolvió el token de acceso.");
    // Solo actualiza la contraseña cuando el usuario eligió una (registro o recuperación).
    // Las cuentas antiguas que dejaron el campo vacío conservan su acceso sin contraseña.
    if (password && link.user?.id) {
      await supabaseRequest("/auth/v1/admin/users/" + encodeURIComponent(link.user.id), {
        method: "PUT",
        admin: true,
        body: { password, email_confirm: true }
      });
    }

    const session = await supabaseRequest("/auth/v1/verify", {
      method: "POST",
      body: { type: "magiclink", token_hash: tokenHash }
    });
    if (!session.access_token || !session.refresh_token || !session.user) {
      throw new Error("Supabase no devolvió una sesión válida.");
    }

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
    return res.status(200).json({
      verified: true,
      message: "Cuenta y sesión verificadas correctamente.",
      session: {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_in: session.expires_in,
        expires_at: session.expires_at,
        token_type: session.token_type || "bearer"
      }
    });
  } catch (error) {
    console.error("Halo/Supabase verification error:", error.message);
    return res.status(500).json({ error: error.message || "No se pudo completar el acceso. Inténtalo de nuevo." });
  }
};
