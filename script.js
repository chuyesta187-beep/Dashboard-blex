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
  const sidebarToggle = document.getElementById('sidebar-toggle');
  const sidebar = document.getElementById('dashboard-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const dashboard = document.querySelector('.dashboard-content');
  const serversContent = document.getElementById('servers-content');
  const serversGrid = document.getElementById('servers-grid');
  const serversNote = document.getElementById('servers-note');
  const adminView = document.getElementById('server-admin-view');
  const navHome = document.getElementById('nav-home');
  const navServers = document.getElementById('nav-servers');
  const navSupport = document.getElementById('nav-support');
  const supportContent = document.getElementById('support-content');
  const supportForm = document.getElementById('support-form');
  const supportInbox = document.getElementById('support-inbox');
  const supportTicketList = document.getElementById('support-ticket-list');
  const supportFeedback = document.getElementById('support-feedback');

  function closeSidebar() {
    sidebar.hidden = true;
    backdrop.hidden = true;
    sidebarToggle.setAttribute('aria-expanded', 'false');
  }
  function showSection(section) {
    dashboard.hidden = section !== 'home';
    serversContent.hidden = section !== 'servers';
    adminView.hidden = true;
    supportContent.hidden = section !== 'support';
    navHome.classList.toggle('active', section === 'home');
    navServers.classList.toggle('active', section === 'servers');
    navSupport.classList.toggle('active', section === 'support');
    closeSidebar();
    if (section === 'servers') loadServers();
    if (section === 'support') loadSupportInbox();
  }
  sidebarToggle.addEventListener('click', () => {
    const opening = sidebar.hidden;
    sidebar.hidden = !opening;
    backdrop.hidden = !opening;
    sidebarToggle.setAttribute('aria-expanded', String(opening));
  });
  backdrop.addEventListener('click', closeSidebar);
  navHome.addEventListener('click', () => showSection('home'));
  navServers.addEventListener('click', () => showSection('servers'));
  navSupport.addEventListener('click', () => {
    document.getElementById('support-discord-user').value = accountName.textContent || 'Cuenta de Discord';
    showSection('support');
  });

  async function loadSupportInbox() {
    try {
      const response = await fetch('/api/support', { credentials: 'same-origin', cache: 'no-store' });
      if (response.status === 403) {
        supportInbox.hidden = true;
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cargar el soporte');
      supportInbox.hidden = false;
      supportTicketList.replaceChildren();
      if (!data.tickets.length) {
        const empty = document.createElement('p');
        empty.className = 'servers-state';
        empty.textContent = 'Todavía no hay solicitudes recibidas.';
        supportTicketList.appendChild(empty);
      }
      data.tickets.forEach(ticket => {
        const card = document.createElement('article');
        card.className = 'support-ticket';
        const heading = document.createElement('div');
        heading.className = 'support-ticket-heading';
        const title = document.createElement('strong');
        title.textContent = ticket.subject + ' · #' + ticket.ticket_code;
        const status = document.createElement('span');
        status.className = 'support-ticket-status';
        status.textContent = ticket.status;
        heading.append(title, status);
        const details = document.createElement('p');
        details.textContent = ticket.name + ' · ' + ticket.email + ' · Discord: ' + ticket.discord_username;
        const description = document.createElement('p');
        description.textContent = ticket.description;
        const meta = document.createElement('small');
        meta.textContent = ticket.type + ' · ' + ticket.service + ' · Prioridad ' + ticket.priority + ' · ' + new Date(ticket.created_at).toLocaleString('es-CO');
        card.append(heading, details, description, meta);
        supportTicketList.appendChild(card);
      });
    } catch (error) {
      supportInbox.hidden = false;
      supportTicketList.textContent = error.message || 'Error al cargar solicitudes.';
    }
  }
  document.getElementById('support-refresh').addEventListener('click', loadSupportInbox);
  supportForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = supportForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    supportFeedback.textContent = 'Enviando solicitud...';
    const formData = new FormData(supportForm);
    const payload = Object.fromEntries(formData.entries());
    payload.privacyAccepted = formData.has('privacyAccepted');
    try {
      const response = await fetch('/api/support', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo enviar la solicitud');
      supportFeedback.textContent = 'Solicitud enviada. Tu número de ticket es #' + data.ticketCode + '.';
      supportForm.reset();
      document.getElementById('support-discord-user').value = accountName.textContent || 'Cuenta de Discord';
    } catch (error) {
      supportFeedback.textContent = error.message || 'Ocurrió un error al enviar la solicitud.';
    } finally {
      submit.disabled = false;
    }
  });

  async function loadServers() {
    serversGrid.textContent = 'Cargando tus servidores...';
    try {
      const response = await fetch('/api/guilds', { credentials: 'same-origin' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudieron cargar los servidores');
      serversGrid.replaceChildren();
      serversGrid.dataset.loaded = 'true';
      if (!data.guilds.length) {
        const empty = document.createElement('p');
        empty.className = 'servers-state';
        empty.textContent = 'Tu cuenta no tiene servidores disponibles.';
        serversGrid.appendChild(empty);
      }
      data.guilds.forEach(guild => {
        const card = document.createElement('article');
        card.className = 'server-card';
        const icon = document.createElement('div');
        icon.className = 'server-icon';
        if (guild.icon) {
          const img = document.createElement('img');
          img.src = 'https://cdn.discordapp.com/icons/' + encodeURIComponent(guild.id) + '/' + encodeURIComponent(guild.icon) + '.png?size=96';
          img.alt = '';
          icon.appendChild(img);
        } else {
          icon.textContent = (guild.name || '?').slice(0, 1).toUpperCase();
        }
        const details = document.createElement('div');
        details.className = 'server-details';
        const name = document.createElement('strong');
        name.textContent = guild.name;
        const status = document.createElement('span');
        status.className = 'server-status';
        status.textContent = guild.botPresent ? 'BLEX IA está en este servidor' : 'BLEX IA no está en este servidor';
        details.append(name, status);
        const action = document.createElement('button');
        action.className = 'server-action';
        action.type = 'button';
        if (guild.botPresent) {
          action.textContent = 'Administración';
          action.addEventListener('click', () => {
            serversContent.hidden = true;
            adminView.hidden = false;
            document.getElementById('admin-server-name').textContent = guild.name;
          });
        } else {
          action.textContent = 'Invitar';
          action.addEventListener('click', () => {
            const invite = 'https://discord.com/oauth2/authorize?client_id=1578505592585191585&scope=bot%20applications.commands&permissions=0&guild_id=' + encodeURIComponent(guild.id) + '&disable_guild_select=true';
            const inviteWindow = window.open(invite, '_blank', 'noopener,noreferrer');
            // Al volver de Discord, actualizar la lista para detectar la incorporación del bot.
            if (inviteWindow) {
              const refreshOnReturn = () => {
                if (!inviteWindow.closed) return;
                window.removeEventListener('focus', refreshOnReturn);
                loadServers();
              };
              window.addEventListener('focus', refreshOnReturn);
            }
            setTimeout(loadServers, 5000);
          });
        }
        card.append(icon, details, action);
        serversGrid.appendChild(card);
      });
      serversNote.textContent = data.botCheckAvailable
        ? 'La presencia de BLEX IA se comprueba con el bot.'
        : 'Configura DISCORD_BOT_TOKEN en Vercel para detectar en qué servidores está BLEX IA.';
    } catch (error) {
      serversGrid.replaceChildren();
      const message = document.createElement('p');
      message.className = 'servers-state';
      message.textContent = error.message || 'Error al cargar los servidores.';
      serversGrid.appendChild(message);
      serversGrid.dataset.loaded = '';
    }
  }
  document.getElementById('back-servers').addEventListener('click', () => showSection('servers'));
  // Refrescar al volver a la pestaña y periódicamente mientras se consulta Servidores.
  window.addEventListener('focus', () => {
    if (!serversContent.hidden) loadServers();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !serversContent.hidden) loadServers();
  });
  setInterval(() => {
    if (!document.hidden && !serversContent.hidden) loadServers();
  }, 15000);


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
