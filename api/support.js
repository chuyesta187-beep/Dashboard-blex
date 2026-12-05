const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");

const SUPPORT_ADMIN_ID = "1574644219820253266";
const runtimeRoot = process.env.VERCEL
  ? path.join("/tmp", "blex-support")
  : process.cwd();
const DATA_PATH = path.join(runtimeRoot, "data.js");
const BACKUP_DIR = path.join(runtimeRoot, "backups");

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

function serializeData(data) {
  return "module.exports = " + JSON.stringify(data, null, 2) + ";\n";
}

function parseData(source) {
  const match = source.match(/^\s*module\.exports\s*=\s*([\s\S]*?)\s*;?\s*$/);
  if (!match) throw new Error("El archivo data.js no tiene un formato válido.");
  const parsed = JSON.parse(match[1]);
  if (!parsed || !Array.isArray(parsed.tickets)) throw new Error("La estructura de data.js está dañada.");
  return parsed;
}

async function ensureFiles() {
  await fs.mkdir(BACKUP_DIR, { recursive: true });
  try {
    await fs.access(DATA_PATH);
  } catch {
    const seedPath = path.join(process.cwd(), "data.js");
    let initial = { tickets: [], updatedAt: null };
    if (seedPath !== DATA_PATH) {
      try { initial = parseData(await fs.readFile(seedPath, "utf8")); } catch {}
    }
    await fs.writeFile(DATA_PATH, serializeData(initial), { flag: "wx" }).catch(error => {
      if (error.code !== "EEXIST") throw error;
    });
  }
}

async function readData() {
  await ensureFiles();
  return parseData(await fs.readFile(DATA_PATH, "utf8"));
}

async function saveData(mutate) {
  const current = await readData();
  const next = mutate(current);
  const backupName = "data-" + new Date().toISOString().replace(/[:.]/g, "-") + "-" + crypto.randomBytes(3).toString("hex") + ".js";
  await fs.writeFile(path.join(BACKUP_DIR, backupName), serializeData(current), { flag: "wx" });
  const temporary = DATA_PATH + "." + crypto.randomBytes(4).toString("hex") + ".tmp";
  await fs.writeFile(temporary, serializeData(next), { flag: "wx" });
  await fs.rename(temporary, DATA_PATH);
  return next;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Cookie");
  const session = readSession(req);
  if (!session) return res.status(401).json({ error: "Inicia sesión con Discord para usar Web Soporte." });

  try {
    if (req.method === "GET") {
      if (session.user.id !== SUPPORT_ADMIN_ID) return res.status(403).json({ error: "Acceso privado." });
      const data = await readData();
      const tickets = data.tickets.slice().sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)).slice(0, 200);
      return res.status(200).json({ tickets });
    }

    if (req.method === "PATCH") {
      if (session.user.id !== SUPPORT_ADMIN_ID) return res.status(403).json({ error: "Acceso privado." });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const ticketCode = typeof body.ticketCode === "string" ? body.ticketCode.trim() : "";
      const status = body.status;
      if (!ticketCode || !["Respondida", "Cerrada"].includes(status)) {
        return res.status(400).json({ error: "Solicitud de actualización no válida." });
      }
      let found = false;
      await saveData(current => ({
        ...current,
        tickets: current.tickets.map(ticket => {
          if (ticket.ticket_code !== ticketCode) return ticket;
          found = true;
          return { ...ticket, status, updated_at: new Date().toISOString() };
        }),
        updatedAt: new Date().toISOString()
      }));
      if (!found) return res.status(404).json({ error: "No se encontró el ticket." });
      return res.status(200).json({ ok: true, status });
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

      const attachments = Array.isArray(body.attachments) ? body.attachments : [];
      if (attachments.length > 3) return res.status(400).json({ error: "Máximo 3 imágenes por solicitud." });
      const safeAttachments = [];
      let totalBytes = 0;
      for (const file of attachments) {
        if (!file || typeof file.data !== "string" || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(file.data)) {
          return res.status(400).json({ error: "Una imagen adjunta no tiene un formato válido." });
        }
        const bytes = Buffer.from(file.data.split(",")[1], "base64");
        totalBytes += bytes.length;
        if (bytes.length > 700 * 1024 || totalBytes > 1800 * 1024) return res.status(400).json({ error: "Las imágenes superan el tamaño permitido." });
        safeAttachments.push({ name: clean(file.name).slice(0, 100) || "imagen", data: file.data });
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
        attachments: safeAttachments,
        error_message: clean(body.errorMessage).slice(0, 1500),
        environment: clean(body.environment).slice(0, 180),
        status: "Pendiente",
        created_at: new Date().toISOString()
      };

      await saveData(current => ({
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
