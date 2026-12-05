BLEX IA DASHBOARD — VERCEL + DISCORD OAUTH2.

Incluye bienvenida, lluvia animada, logo original, botón Servidor (https://discord.gg/VM2mw7P4SM), botón Panel web con carga de 60 segundos, login Discord, avatar en la esquina superior, menú Cerrar sesión y pantalla "Panel web en construcción".

PUBLICACIÓN:
1. Sube el contenido de esta carpeta a GitHub y conecta el repositorio a Vercel.
2. En Vercel > Project > Settings > Environment Variables agrega:
   DISCORD_CLIENT_ID = Client ID de tu app Discord
   DISCORD_CLIENT_SECRET = Client Secret de tu app Discord
   DISCORD_REDIRECT_URI = https://TU-DOMINIO.vercel.app/api/auth/callback
   SESSION_SECRET = cadena aleatoria larga y privada
3. En Discord Developer Portal > OAuth2 > Redirects agrega exactamente la misma DISCORD_REDIRECT_URI.
4. Haz Redeploy en Vercel después de guardar las variables.

No subas DISCORD_CLIENT_SECRET ni SESSION_SECRET a GitHub ni los pongas en archivos públicos.
El login real no funcionará hasta configurar esas variables y el redirect URI.
