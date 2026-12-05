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
      loadingTitle.textContent = 'Panel web en preparación';
      loadingMessage.textContent = 'La pantalla de carga terminó. El acceso al panel estará disponible cuando se conecte su dirección.';
      loadingTime.textContent = 'Carga finalizada';
      returnButton.hidden = false;
    }
  }, 1000);
});

returnButton.addEventListener('click', () => {
  clearInterval(loadingInterval);
  loadingScreen.classList.remove('is-visible');
  loadingScreen.setAttribute('aria-hidden', 'true');
});
