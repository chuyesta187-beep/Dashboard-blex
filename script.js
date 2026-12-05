const canvas = document.getElementById('rain');
const ctx = canvas.getContext('2d');
let drops = [], width = 0, height = 0;
function resizeRain() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  width = window.innerWidth; height = window.innerHeight;
  canvas.width = width * ratio; canvas.height = height * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  drops = Array.from({ length: Math.ceil(width / 14) }, () => Math.random() * -height);
}
function animateRain() {
  ctx.clearRect(0, 0, width, height); ctx.lineWidth = 1;
  for (let i = 0; i < drops.length; i++) {
    const y = drops[i], x = i * 14;
    ctx.strokeStyle = i % 5 === 0 ? 'rgba(174, 35, 255, .38)' : 'rgba(0, 195, 255, .34)';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y + 15); ctx.stroke();
    drops[i] += 3.5 + Math.random() * 2.5;
    if (y > height + 18) drops[i] = -18;
  }
  requestAnimationFrame(animateRain);
}
window.addEventListener('resize', resizeRain);
resizeRain(); animateRain();


// Abre una pantalla de carga de 60 segundos al pulsar Panel web.
const panelButton = document.getElementById('panel-button');
const loadingScreen = document.getElementById('loading-screen');
const progressFill = document.getElementById('progress-fill');
const loadingTime = document.getElementById('loading-time');
const loadingTitle = document.getElementById('loading-title');
const loadingMessage = document.getElementById('loading-message');
const returnButton = document.getElementById('return-button');
let loadingInterval = null;

panelButton.addEventListener('click', () => {
  let remaining = 60;
  clearInterval(loadingInterval);
  progressFill.style.width = '0%';
  loadingTitle.textContent = 'Preparando el panel web';
  loadingMessage.textContent = 'Estamos iniciando todo. Esto puede tardar un momento.';
  loadingTime.textContent = '60 segundos restantes';
  returnButton.hidden = true;
  loadingScreen.classList.add('is-visible');
  loadingScreen.setAttribute('aria-hidden', 'false');

  loadingInterval = setInterval(() => {
    remaining -= 1;
    progressFill.style.width = `${((60 - remaining) / 60) * 100}%`;
    loadingTime.textContent = `${remaining} ${remaining === 1 ? 'segundo restante' : 'segundos restantes'}`;
    if (remaining <= 0) {
      clearInterval(loadingInterval);
      loadingTitle.textContent = 'Conectando con Discord';
      loadingMessage.textContent = 'La carga terminó. Te estamos redirigiendo al inicio de sesión de Discord.';
      loadingTime.textContent = 'Redirigiendo…';
      window.location.assign('/api/auth/login');
    }
  }, 1000);
});

returnButton.addEventListener('click', () => {
  clearInterval(loadingInterval);
  loadingScreen.classList.remove('is-visible');
  loadingScreen.setAttribute('aria-hidden', 'true');
});


// Si la sesión de Discord ya existe, mostrar el panel en construcción.
(async function checkDiscordSession() {
  const accountView = document.getElementById('account-view');
  const welcome = document.querySelector('.welcome');
  const avatarButton = document.getElementById('account-avatar-button');
  const avatar = document.getElementById('account-avatar');
  const accountMenu = document.getElementById('account-menu');
  const accountName = document.getElementById('account-name');
  const logoutButton = document.getElementById('logout-button');

  try {
    const response = await fetch('/api/me', { credentials: 'same-origin' });
    if (!response.ok) return;
    const data = await response.json();
    if (!data.authenticated || !data.user) return;

    const user = data.user;
    avatar.src = user.avatar
      ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.png?size=128`
      : 'https://cdn.discordapp.com/embed/avatars/0.png';
    accountName.textContent = user.username || 'Cuenta de Discord';
    welcome.hidden = true;
    accountView.hidden = false;

    avatarButton.addEventListener('click', () => {
      accountMenu.hidden = !accountMenu.hidden;
    });
    logoutButton.addEventListener('click', async () => {
      logoutButton.disabled = true;
      try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); }
      finally { window.location.replace('/'); }
    });
    document.addEventListener('click', (event) => {
      if (!accountMenu.contains(event.target) && !avatarButton.contains(event.target)) {
        accountMenu.hidden = true;
      }
    });
  } catch (error) {
    console.error('No se pudo comprobar la sesión de Discord:', error);
  }
})();
