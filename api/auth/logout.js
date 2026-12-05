module.exports = (req, res) => {
  if (req.method !== "POST") return res.status(405).send("Method not allowed");

  res.setHeader("Set-Cookie", "blex_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({ ok: true });
};
