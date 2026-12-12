const crypto = require("crypto");
const SUPPORT_STAFF_ID = "1574644219820253266";
const VIEW_CHANNEL = "1024";

async function discord(path, token, options = {}) {
  const response = await fetch("https://discord.com/api/v10" + path, {
    ...options,
    headers: {
      Authorization: "Bot " + token,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message || "Discord API error");
  return data;
}

function verifySignature(req, publicKeyHex) {
  const signature = req.headers["x-signature-ed25519"];
  const timestamp = req.headers["x-signature-timestamp"];
  const raw = req.rawBody;
  if (!signature || !timestamp || !raw || !publicKeyHex) return false;
  try {
    const key = crypto.createPublicKey({
      key: Buffer.concat([
        Buffer.from("302a300506032b6570032100", "hex"),
        Buffer.from(publicKeyHex, "hex")
      ]),
      format: "der",
      type: "spki"
    });
    const message = Buffer.concat([Buffer.from(String(timestamp)), Buffer.isBuffer(raw) ? raw : Buffer.from(raw)]);
    return crypto.verify(null, message, key, Buffer.from(signature, "hex"));
  } catch { return false; }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  if (!verifySignature(req, process.env.DISCORD_APP_PUBLIC_KEY || "")) {
    return res.status(401).send("Invalid request signature");
  }

  let interaction;
  try {
    const raw = req.rawBody;
    interaction = JSON.parse(Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw));
  } catch {
    return res.status(400).send("Invalid JSON");
  }

  if (interaction.type === 1) return res.status(200).json({ type: 1 });
  if (interaction.type !== 3) return res.status(200).json({ type: 4, data: { content: "Interacción no compatible.", flags: 64 } });

  const customId = interaction.data?.custom_id || "";
  const match = /^ticket_close:(\d{17,20})$/.exec(customId);
  if (!match) return res.status(200).json({ type: 4, data: { content: "Este botón no es válido.", flags: 64 } });

  const ownerId = match[1];
  const actorId = String(interaction.member?.user?.id || interaction.user?.id || "");
  if (actorId !== ownerId && actorId !== SUPPORT_STAFF_ID) {
    return res.status(200).json({ type: 4, data: { content: "No tienes permiso para cerrar este ticket.", flags: 64 } });
  }

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return res.status(200).json({ type: 4, data: { content: "El sistema de tickets no está configurado.", flags: 64 } });

  try {
    const channelId = String(interaction.channel_id || "");
    const channel = await discord("/channels/" + encodeURIComponent(channelId), token);
    if (!channel.parent_id) throw new Error("Not a ticket channel");
    const parent = await discord("/channels/" + encodeURIComponent(channel.parent_id), token);
    if (parent.name !== "🎫 TICKETS" || String(channel.guild_id || interaction.guild_id) !== String(interaction.guild_id)) {
      throw new Error("Not a support ticket");
    }

    await Promise.all([
      discord("/channels/" + encodeURIComponent(channelId), token, {
        method: "PATCH",
        body: JSON.stringify({ name: ("cerrado-" + channel.name.replace(/^ticket-/, "")).slice(0, 100) })
      }),
      discord("/channels/" + encodeURIComponent(channelId) + "/permissions/" + encodeURIComponent(ownerId), token, {
        method: "PUT",
        body: JSON.stringify({ type: 1, allow: "0", deny: VIEW_CHANNEL })
      })
    ]);
    return res.status(200).json({
      type: 4,
      data: { content: "🔒 Ticket cerrado. El acceso del usuario que lo abrió ha sido retirado.", flags: 64 }
    });
  } catch (error) {
    console.error("Ticket close error:", error);
    return res.status(200).json({ type: 4, data: { content: "No se pudo cerrar este ticket. Comprueba que el bot tenga permisos.", flags: 64 } });
  }
};
