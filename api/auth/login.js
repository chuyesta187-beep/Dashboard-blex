const crypto = require("crypto");

module.exports = (req, res) => {
  if (req.method !== "GET") return res.status(405).send("Method not allowed");

  const { DISCORD_CLIENT_ID, DISCORD_REDIRECT_URI } = process.env;
  if (!DISCORD_CLIENT_ID || !DISCORD_REDIRECT_URI) {
    return res.status(500).send("Faltan DISCORD_CLIENT_ID o DISCORD_REDIRECT_URI en Vercel.");
  }

  const state = crypto.randomBytes(24).toString("hex");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Set-Cookie", `oauth_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`);

  const params = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: DISCORD_REDIRECT_URI,
    response_type: "code",
    scope: "identify guilds",
    state
  });

  return res.redirect("https://discord.com/oauth2/authorize?" + params.toString());
};
