const crypto = require("crypto");

function cookies(header = "") {
  return Object.fromEntries(
    header.split(";").map(x => x.trim()).filter(Boolean).map(x => {
      const i = x.indexOf("=");
      return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))];
    })
  );
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ allowed: false, reason: "method_not_allowed" });

  const secret = process.env.SESSION_SECRET;
  const token = cookies(req.headers.cookie).blex_session;
  if (!secret || !token) return res.status(401).json({ allowed: false, reason: "unauthorized" });

  const [payload, signature] = token.split(".");
  if (!payload || !signature) return res.status(401).json({ allowed: false, reason: "unauthorized" });

  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    return res.status(401).json({ allowed: false, reason: "unauthorized" });
  }

  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!session.user?.id || !session.exp || session.exp < Date.now()) {
      return res.status(401).json({ allowed: false, reason: "unauthorized" });
    }

    // Acceso anticipado: cualquier usuario con una sesión válida puede entrar a NITRO.
    return res.status(200).json({
      allowed: true,
      earlyAccess: true,
      founder: String(session.user.id).trim() === "1574644219820253266",
      premiumType: Number(session.user.premium_type || 0)
    });
  } catch (error) {
    console.error("NITRO early access verification failed:", error);
    return res.status(503).json({ allowed: false, reason: "unavailable" });
  }
};
