const crypto = require("crypto");

function cookies(header = "") {
  return Object.fromEntries(
    header.split(";").map(x => x.trim()).filter(Boolean).map(x => {
      const i = x.indexOf("=");
      return [x.slice(0, i), decodeURIComponent(x.slice(i + 1))];
    })
  );
}

module.exports = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const token = cookies(req.headers.cookie).blex_session;
  const secret = process.env.SESSION_SECRET;

  if (!token || !secret) return res.status(401).json({ authenticated: false, user: null });

  const [payload, signature] = token.split(".");
  if (!payload || !signature) return res.status(401).json({ authenticated: false, user: null });

  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    return res.status(401).json({ authenticated: false, user: null });
  }

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!data.user || !data.user.id || data.exp < Date.now()) {
      return res.status(401).json({ authenticated: false, user: null });
    }
    const createdAt = Number((BigInt(data.user.id) >> 22n) + 1420070400000n);
    const minimumAccountAge = 3 * 24 * 60 * 60 * 1000;
    const age = Date.now() - createdAt;
    if (!Number.isFinite(createdAt) || age < minimumAccountAge) {
      return res.status(403).json({
        authenticated: false,
        reason: "account_too_new",
        daysRemaining: Math.max(1, Math.ceil((minimumAccountAge - age) / (24 * 60 * 60 * 1000)))
      });
    }
    return res.status(200).json({ authenticated: true, user: data.user });
  } catch {
    return res.status(401).json({ authenticated: false, user: null });
  }
};
