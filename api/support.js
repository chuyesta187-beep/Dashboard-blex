const crypto = require("crypto");
const SUPPORT_ADMIN_ID = "1574644219820253266";
const DATA_PATH = "data.js";
const BACKUP_PREFIX = "backups/";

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

async function blobSdk() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("Falta conectar el almacenamiento privado de Vercel Blob (BLOB_READ_WRITE_TOKEN).");
  }
  return import("@vercel/blob");
}

function serializeData(data) {
  return "module.exports = " + JSON.stringify(data, null, 2) + ";\n";
}

function parseData(source) {
  const match = source.match(/^\\s*module\\.exports\\s*=\\s*([\\s\\S]*?)\\s*;?\\s*$/);
  if (!match) throw new Error("El archivo data.js almacenado no tiene un formato válido.");
  const parsed = JSON.parse(match[1]);
  if (!parsed || !Array.isArray(parsed.tickets)) throw new Error("La estructura de data.js está dañada.");
  return parsed;
}

async function readData(blob) {
  const current = await blob.get(DATA_PATH, { access: "private", useCache: false });
  if (!current) return { data: { tickets: [], updatedAt: null }, etag: null };
  const source = await new Response(current.stream).text();
  return { data: parseData(source), etag: current.blob.etag };
}

async function saveData(blob, mutate) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await readData(blob);
    const next = mutate(current.data);
    const backupName = BACKUP_PREFIX + "data-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + crypto.randomBytes(4).toString("hex") + ".js";

    // Save the previous state before replacing data.js.
    await blob.put(backupName, serializeData(current.data), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/javascript",
      cacheControlMaxAge: 60
    });

    try {
      const options = {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: Boolean(current.etag),
        contentType: "application/javascript",
        cacheControlMaxAge: 60
      };
      if (current.etag) options.ifMatch = current.etag;
      await blob.put(DATA_PATH, serializeData(next), options);
      return next;
    } catch (error) {
      const conflict = error?.status === 409 || error?.status === 412 ||
        /precondition|alreadyexists|already exists|conflict/i.test(String(error?.name || "") + " " + String(error?.message || ""));
      if (!conflict || attempt === 4) throw error;
    }
  }
  throw new Error("No se pudo guardar por cambios simultáneos. Inténtalo de nuevo.");
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Cookie");
  const session = readSession(req);
  if (!session) return res.status(401).json({ error: "Inicia sesión con Discord para usar Web Soporte." });

  try {
    const blob = await blobSdk();

    if (req.method === "GET") {
      if (session.user.id !== SUPPORT_ADMIN_ID) return res.status(403).json({ error: "Acceso privado." });
      const { data } = await readData(blob);
      const tickets = data.tickets.slice().sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)).slice(0, 200);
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
      if (email.length > 160 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return res.status(400).json({ error: "Introduce un correo electrónico válido." });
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
        status: "Pendiente",
        created_at: new Date().toISOString()
      };

      await saveData(blob, current => ({
        tickets: [record, ...current.tickets],
        updatedAt: new Date().toISOString()
      }));
      return res.status(201).json({ ok: true, ticketCode });
    }

    return res.status(405).json({ error: "Método no permitido." });
  } catch (error) {
    console.error("Support API error:", error);
    return res.status(500).json({ error: error.message || "Error interno de soporte." });
  }
};
