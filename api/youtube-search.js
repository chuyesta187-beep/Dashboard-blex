// Búsqueda pública de videos musicales sin API key.
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método no permitido." });
  }
  const query = String(req.query?.q || "").trim().slice(0, 100);
  if (query.length < 2) return res.status(400).json({ error: "Escribe al menos 2 caracteres." });
  const instances = ["https://inv.nadeko.net", "https://inv.nadeko.net"];
  for (const instance of instances) {
    try {
      const url = instance + "/api/v1/search?" + new URLSearchParams({ q: query, type: "video" });
      const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(7000) });
      if (!response.ok) continue;
      const data = await response.json();
      const items = (Array.isArray(data) ? data : []).filter(v => v.videoId).slice(0, 8).map(v => ({
        id: String(v.videoId),
        title: String(v.title || "Video de YouTube").slice(0, 180),
        channel: String(v.author || "YouTube").slice(0, 80)
      }));
      return res.status(200).json({ items });
    } catch (error) {
      console.error("Public video search failed:", error?.message || error);
    }
  }
  return res.status(502).json({ error: "El buscador público no está disponible ahora. Inténtalo más tarde." });
};
