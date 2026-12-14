const crypto = require("node:crypto");

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

async function supabaseRequest(url, key, path, options = {}) {
  const response = await fetch(url + path, {
    ...options,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(options.headers || {})
    },
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  return { response, data };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });

  const { email, password } = req.body || {};
  const officialEmail = String(process.env.HALO_OWNER_EMAIL || "halosstm@gmail.com").trim().toLowerCase();
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!officialEmail || normalized !== officialEmail) {
    return res.status(403).json({ error: "Este acceso está reservado al correo oficial de Haloia." });
  }
  if (!process.env.CODE_SECRET || !process.env.HALO_OFFICIAL_PASSWORD) {
    return res.status(503).json({ error: "El acceso oficial todavía no está configurado en el servidor." });
  }
  if (typeof password !== "string" || !safeEqual(password, process.env.HALO_OFFICIAL_PASSWORD)) {
    return res.status(401).json({ error: "La contraseña es incorrecta." });
  }

  const supabaseUrl = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return res.status(503).json({ error: "Falta configurar SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL o SUPABASE_ANON_KEY en Vercel. El acceso oficial no se modificó." });
  }

  try {
    let existingUser = null;
    for (let page = 1; page <= 10 && !existingUser; page++) {
      const listed = await supabaseRequest(supabaseUrl, serviceKey,
        "/auth/v1/admin/users?page=" + page + "&per_page=100");
      if (!listed.response.ok) {
        return res.status(502).json({ error: "No se pudo consultar la cuenta de Haloia en Supabase." });
      }
      const users = Array.isArray(listed.data.users) ? listed.data.users : [];
      existingUser = users.find(user => String(user.email || "").toLowerCase() === normalized) || null;
      if (users.length < 100) break;
    }

    if (!existingUser) {
      const created = await supabaseRequest(supabaseUrl, serviceKey, "/auth/v1/admin/users", {
        method: "POST",
        body: JSON.stringify({
          email: normalized,
          password,
          email_confirm: true,
          user_metadata: {
            username: "haloiaoficial",
            display_name: "Haloia",
            haloia_owner: true
          }
        })
      });
      if (!created.response.ok && created.response.status !== 422) {
        return res.status(502).json({ error: "No se pudo crear la cuenta oficial de Haloia en Supabase." });
      }
    }

    // La contraseña oficial ya fue validada arriba. Para una cuenta existente,
    // generar y verificar un magic link internamente crea una sesión sin cambiar
    // la contraseña guardada en Supabase ni exponer la service-role key al cliente.
    let session = null;
    if (existingUser) {
      const generated = await supabaseRequest(supabaseUrl, serviceKey, "/auth/v1/admin/generate_link", {
        method: "POST",
        body: JSON.stringify({ type: "magiclink", email: normalized })
      });
      const tokenHash = generated.data?.hashed_token || generated.data?.properties?.hashed_token;
      if (!generated.response.ok || !tokenHash) {
        console.error("No se pudo generar el enlace interno de acceso oficial:", generated.data?.msg || generated.data?.message || generated.response.status);
        return res.status(502).json({ error: "No se pudo preparar una sesión segura para la cuenta oficial. La contraseña de Supabase no se modificó." });
      }

      const verified = await fetch(supabaseUrl + "/auth/v1/verify", {
        method: "POST",
        headers: { apikey: anonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "magiclink", token_hash: tokenHash }),
        cache: "no-store"
      });
      session = await verified.json().catch(() => ({}));
      if (!verified.ok || !session.access_token || !session.refresh_token) {
        console.error("No se pudo verificar el enlace interno de acceso oficial:", session?.msg || session?.message || verified.status);
        return res.status(502).json({ error: "Supabase no pudo completar la sesión segura de la cuenta oficial. La contraseña no se modificó." });
      }
    } else {
      const signedIn = await fetch(supabaseUrl + "/auth/v1/token?grant_type=password", {
        method: "POST",
        headers: { apikey: anonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalized, password }),
        cache: "no-store"
      });
      session = await signedIn.json().catch(() => ({}));
      if (!signedIn.ok || !session.access_token || !session.refresh_token) {
        return res.status(502).json({ error: "La cuenta oficial se creó, pero no se pudo iniciar su sesión en Supabase." });
      }
    }

    const payload = Buffer.from(JSON.stringify({
      email: normalized,
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000
    })).toString("base64url");
    const signature = crypto.createHmac("sha256", process.env.CODE_SECRET)
      .update(payload).digest("base64url");

    res.setHeader("Set-Cookie", [
      "halo_verify=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0",
      "halo_access=" + payload + "." + signature + "; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=2592000"
    ]);
    return res.status(200).json({
      verified: true,
      message: "Acceso oficial confirmado y vinculado con Supabase.",
      session: {
        access_token: session.access_token,
        refresh_token: session.refresh_token
      }
    });
  } catch (error) {
    console.error("Fallo al vincular la cuenta oficial de Haloia:", error?.message || "Error desconocido");
    return res.status(500).json({ error: "No se pudo completar la vinculación con Supabase. Inténtalo de nuevo." });
  }
};
