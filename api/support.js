const crypto = require("crypto");
const SUPPORT_ADMIN_ID = "1574644219820253266";

function readSession(req) {
  const cookies = Object.fromEntries((req.headers.cookie || "").split(";").map(x => x.trim()).filter(Boolean).map(x => {
    const i = x.indexOf("=");
    return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))];
  }));
  const token = cookies.blex_session;
  const secret = process.env.SESSION_SECRET;
  if (!token || !secret) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    return data.exp > Date.now() && data.user?.id ? data : null;
  } catch { return null; }
}

function databaseConfig() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("El sistema de soporte todavía no tiene la base de datos configurada.");
  return { url: url.replace(/\/$/, ""), key };
}

async function dbRequest(path, options = {}) {
  const { url, key } = databaseConfig();
  const response = await fetch(url + "/rest/v1/" + path, {
    ...options,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch {}
  if (!response.ok) {
    console.error("Support database error:", response.status, raw);
    throw new Error("No se pudo completar la operación de soporte.");
  }
  return data;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Cookie");
  const session = readSession(req);
  if (!session) return res.status(401).json({ error: "Inicia sesión con Discord para usar Web Soporte." });

  try {
    if (req.method === "GET") {
      if (session.user.id !== SUPPORT_ADMIN_ID) return res.status(403).json({ error: "Acceso privado." });
      const tickets = await dbRequest("support_tickets?select=*&order=created_at.desc&limit=200");
      return res.status(200).json({ tickets });
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const clean = value => typeof value === "string" ? value.trim() : "";
      const name = clean(body.name);
      const email = clean(body.email).toLowerCase();
      const type = clean(body.type);
      const subject = clean(body.subject);
      const service = clean(body.service);
      const priority = clean(body.priority);
      const description = clean(body.description);
      if (!body.privacyAccepted) return res.status(400).json({ error: "Debes aceptar la política de privacidad." });
      if (name.length < 2 || name.length > 80) return res.status(400).json({ error: "Revisa el nombre (2 a 80 caracteres)." });
      if (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Introduce un correo electrónico válido." });
      if (!type || !subject || subject.length > 120 || !service || description.length < 15 || description.length > 5000) {
        return res.status(400).json({ error: "Completa la categoría, el asunto, el servicio y una descripción de al menos 15 caracteres." });
      }
      const allowedPriorities = ["Baja", "Normal", "Alta", "Urgente"];
      const ticketCode = crypto.randomBytes(4).toString("hex").toUpperCase();
      const record = {
        ticket_code: ticketCode,
        user_id: session.user.id,
        discord_username: session.user.global_name || session.user.username || "Usuario Discord",
        name, email, type, subject, service,
        priority: allowedPriorities.includes(priority) ? priority : "Normal",
        started_at: clean(body.startedAt).slice(0, 100),
        attempted: clean(body.attempted).slice(0, 1200),
        steps: clean(body.steps).slice(0, 1600),
        description,
        error_message: clean(body.errorMessage).slice(0, 1500),
        environment: clean(body.environment).slice(0, 180),
        status: "Pendiente"
      };
      await dbRequest("support_tickets", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(record)
      });
      return res.status(201).json({ ok: true, ticketCode });
    }

    return res.status(405).json({ error: "Método no permitido." });
  } catch (error) {
    console.error("Support API error:", error);
    return res.status(500).json({ error: error.message || "Error interno de soporte." });
  }
};
