// Busca videos desde la página pública de resultados de YouTube.
// No requiere API key ni variables adicionales.
function extractJsonObject(source, start) {
  const first = source.indexOf("{", start);
  if (first < 0) return null;
  let depth = 0, inString = false, escaped = false;
  for (let i = first; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return source.slice(first, i + 1);
  }
  return null;
}

function collectVideos(node, output, seen) {
  if (!node || typeof node !== "object" || output.length >= 8) return;
  if (node.videoRenderer && node.videoRenderer.videoId) {
    const video = node.videoRenderer;
    const id = String(video.videoId);
    if (!seen.has(id)) {
      seen.add(id);
      const runs = video.title?.runs || [];
      const title = runs.map(run => run.text || "").join("") || video.title?.simpleText || "Video de YouTube";
      const channel = video.ownerText?.runs?.map(run => run.text || "").join("") ||
        video.longBylineText?.runs?.map(run => run.text || "").join("") || "YouTube";
      output.push({ id, title: title.slice(0, 180), channel: channel.slice(0, 80) });
    }
  }
  for (const value of Object.values(node)) {
    if (output.length >= 8) break;
    if (value && typeof value === "object") {
      if (Array.isArray(value)) value.forEach(item => collectVideos(item, output, seen));
      else collectVideos(value, output, seen);
    }
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Método no permitido." });
  }
  const query = String(req.query?.q || "").trim().slice(0, 100);
  if (query.length < 2) return res.status(400).json({ error: "Escribe al menos 2 caracteres." });

  try {
    const url = "https://www.youtube.com/results?" + new URLSearchParams({
      search_query: query,
      sp: "EgIQAQ%253D%253D"
    });
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        "Accept-Language": "es-CO,es;q=0.9,en;q=0.7",
        "Accept": "text/html,application/xhtml+xml"
      },
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error("YouTube respondió " + response.status);
    const html = await response.text();
    const markers = ["var ytInitialData = ", "ytInitialData = ", '"ytInitialData":'];
    let parsed = null;
    for (const marker of markers) {
      const at = html.indexOf(marker);
      if (at < 0) continue;
      const json = extractJsonObject(html, at + marker.length);
      if (json) {
        try { parsed = JSON.parse(json); break; } catch (_) {}
      }
    }
    if (!parsed) throw new Error("No se pudo interpretar la respuesta de YouTube");
    const items = [];
    collectVideos(parsed, items, new Set());
    return res.status(200).json({ items });
  } catch (error) {
    console.error("YouTube search failed:", error?.message || error);
    return res.status(502).json({
      error: "YouTube no está entregando resultados en este momento. Inténtalo de nuevo más tarde."
    });
  }
};
