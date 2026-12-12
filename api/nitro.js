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

    const discordUserId = String(session.user.id).trim();
    if (discordUserId === "1574644219820253266") {
      return res.status(200).json({ allowed: true, founder: true, premiumType: 0 });
    }

    if (!session.accessToken) {
      return res.status(401).json({ allowed: false, reason: "unauthorized" });
    }

    const discordResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: "Bearer " + session.accessToken }
    });
    if (!discordResponse.ok) {
      return res.status(503).json({ allowed: false, reason: "unavailable" });
    }

    const discordUser = await discordResponse.json();
    const premiumType = discordUser.premium_type == null ? 0 : Number(discordUser.premium_type);
    if (!discordUser.id || discordUser.id !== session.user.id || !Number.isInteger(premiumType)) {
      return res.status(503).json({ allowed: false, reason: "unavailable" });
    }
    if (premiumType === 1 || premiumType === 2) {
      return res.status(200).json({ allowed: true, founder: false, premiumType });
    }
    if (premiumType === 3) {
      return res.status(403).json({ allowed: false, reason: "nitro_basic", premiumType });
    }
    return res.status(403).json({ allowed: false, reason: "no_nitro", premiumType });
  } catch (error) {
    console.error("Nitro access verification failed:", error);
    return res.status(503).json({ allowed: false, reason: "unavailable" });
  }
};
