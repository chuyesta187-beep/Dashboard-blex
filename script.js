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
  const navStaff = document.getElementById('nav-staff');
  const navMiniGame = document.getElementById('nav-minigame');
  const miniGameContent = document.getElementById('minigame-content');
  const staffContent = document.getElementById('staff-content');
  const staffGrid = document.getElementById('staff-grid');
  const supportContent = document.getElementById('support-content');
  const supportForm = document.getElementById('support-form');
  const supportInbox = document.getElementById('support-inbox');
  const supportTicketList = document.getElementById('support-ticket-list');
  const supportFeedback = document.getElementById('support-feedback');
  const supportAttachments = document.getElementById('support-attachments');
  const supportImagePreview = document.getElementById('support-image-preview');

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
    staffContent.hidden = section !== 'staff';
    miniGameContent.hidden = section !== 'minigame';
    navHome.classList.toggle('active', section === 'home');
    navServers.classList.toggle('active', section === 'servers');
    navSupport.classList.toggle('active', section === 'support');
    navStaff.classList.toggle('active', section === 'staff');
    navMiniGame.classList.toggle('active', section === 'minigame');
    closeSidebar();
    if (section === 'servers') loadServers();
    if (section === 'support') loadSupportInbox();
    if (section === 'staff') loadStaff();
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
  navStaff.addEventListener('click', () => showSection('staff'));
  navMiniGame.addEventListener('click', () => showSection('minigame'));
  document.querySelectorAll('[data-footer-section]').forEach(link => {
    link.addEventListener('click', event => {
      event.preventDefault();
      const section = link.dataset.footerSection;
      if (section === 'support') {
        document.getElementById('support-discord-user').value = accountName.textContent || 'Cuenta de Discord';
      }
      showSection(section);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  let staffLoaded = false;
  async function loadStaff() {
    if (staffLoaded) return;
    staffGrid.textContent = 'Cargando perfil...';
    try {
      const response = await fetch('/api/staff', { credentials: 'same-origin' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cargar el equipo.');
      staffGrid.replaceChildren();
      for (const member of data.staff || []) {
        const card = document.createElement('article');
        card.className = 'staff-card';
        const image = document.createElement('img');
        image.className = 'staff-avatar';
        image.alt = 'Avatar de ' + member.username;
        image.src = member.avatar
          ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(member.id)}/${encodeURIComponent(member.avatar)}.png?size=256`
          : 'https://cdn.discordapp.com/embed/avatars/0.png';
        const details = document.createElement('div');
        details.className = 'staff-details';
        const name = document.createElement('h2');
        name.textContent = member.globalName || member.username;
        const username = document.createElement('p');
        username.textContent = '@' + member.username;
        const role = document.createElement('span');
        role.className = 'staff-role';
        role.textContent = 'FOUNDER';
        details.append(name, username, role);
        card.append(image, details);
        staffGrid.append(card);
      }
      if (!staffGrid.children.length) staffGrid.textContent = 'No hay perfiles disponibles.';
      staffLoaded = true;
    } catch (error) {
      staffGrid.textContent = error.message || 'No se pudo cargar el perfil del equipo.';
    }
  }

  const supportDetailModal = document.getElementById('support-detail-modal');
  const supportDetailBody = document.getElementById('support-detail-body');
  let supportTicketsCache = [];

  function showSupportTicket(ticket) {
    supportDetailBody.replaceChildren();
    const heading = document.createElement('div');
    heading.className = 'support-detail-heading';
    const title = document.createElement('h2');
    title.id = 'support-detail-title';
    title.textContent = ticket.subject + ' · #' + ticket.ticket_code;
    const status = document.createElement('span');
    status.className = 'support-ticket-status';
    status.textContent = ticket.status || 'Pendiente';
    heading.append(title, status);
    supportDetailBody.appendChild(heading);

    const fields = [
      ['Solicitante', ticket.name], ['Correo', ticket.email],
      ['Discord', ticket.discord_username], ['Tipo', ticket.type],
      ['Servicio', ticket.service], ['Prioridad', ticket.priority],
      ['Fecha', new Date(ticket.created_at).toLocaleString('es-CO')],
      ['Cuándo comenzó', ticket.started_at], ['Qué intentaba hacer', ticket.attempted],
      ['Pasos para reproducir', ticket.steps], ['Descripción', ticket.description],
      ['Mensaje de error', ticket.error_message], ['Dispositivo / navegador', ticket.environment]
    ];
    const grid = document.createElement('div');
    grid.className = 'support-detail-fields';
    fields.forEach(([label, value]) => {
      if (!value) return;
      const item = document.createElement('section');
      const name = document.createElement('strong');
      name.textContent = label;
      const content = document.createElement('p');
      content.textContent = value;
      item.append(name, content);
      grid.appendChild(item);
    });
    supportDetailBody.appendChild(grid);

    if (Array.isArray(ticket.attachments) && ticket.attachments.length) {
      const imagesTitle = document.createElement('h3');
      imagesTitle.textContent = 'Imágenes adjuntas';
      supportDetailBody.appendChild(imagesTitle);
      const images = document.createElement('div');
      images.className = 'support-detail-images';
      ticket.attachments.forEach(file => {
        if (!file || !/^data:image\/(png|jpeg|webp);base64,/.test(file.data || '')) return;
        const img = document.createElement('img');
        img.src = file.data;
        img.alt = file.name || 'Imagen adjunta';
        img.loading = 'lazy';
        img.addEventListener('click', () => window.open(file.data, '_blank', 'noopener'));
        images.appendChild(img);
      });
      supportDetailBody.appendChild(images);
    }

    const actions = document.createElement('div');
    actions.className = 'support-detail-actions';
    [['Respondida', 'Marcar respondida'], ['Cerrada', 'Cerrar solicitud']].forEach(([value, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'server-action';
      button.textContent = label;
      button.disabled = ticket.status === value;
      button.addEventListener('click', () => updateSupportStatus(ticket.ticket_code, value));
      actions.appendChild(button);
    });
    supportDetailBody.appendChild(actions);
    supportDetailModal.hidden = false;
  }

  async function updateSupportStatus(ticketCode, status) {
    try {
      const response = await fetch('/api/support', {
        method: 'PATCH', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketCode, status })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo actualizar el ticket.');
      supportDetailModal.hidden = true;
      await loadSupportInbox();
    } catch (error) {
      alert(error.message || 'Error al actualizar la solicitud.');
    }
  }

  document.getElementById('support-detail-close').addEventListener('click', () => { supportDetailModal.hidden = true; });
  supportDetailModal.addEventListener('click', event => { if (event.target === supportDetailModal) supportDetailModal.hidden = true; });

  async function loadSupportInbox() {
    try {
      const response = await fetch('/api/support', { credentials: 'same-origin', cache: 'no-store' });
      if (response.status === 403) { supportInbox.hidden = true; return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cargar el soporte');
      supportInbox.hidden = false;
      supportTicketsCache = data.tickets || [];
      supportTicketList.replaceChildren();
      if (!supportTicketsCache.length) {
        const empty = document.createElement('p');
        empty.className = 'servers-state';
        empty.textContent = 'Todavía no hay solicitudes recibidas.';
        supportTicketList.appendChild(empty);
      }
      supportTicketsCache.forEach(ticket => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'support-ticket support-ticket-open';
        card.dataset.ticketIndex = String(supportTicketsCache.indexOf(ticket));
        const heading = document.createElement('div');
        heading.className = 'support-ticket-heading';
        const title = document.createElement('strong');
        title.textContent = (ticket.subject || ticket.type || 'Solicitud') + ' · #' + ticket.ticket_code;
        const status = document.createElement('span');
        status.className = 'support-ticket-status';
        status.textContent = ticket.status || 'Pendiente';
        heading.append(title, status);
        const details = document.createElement('p');
        details.textContent = ticket.name + ' · ' + ticket.email + ' · Discord: ' + ticket.discord_username;
        const description = document.createElement('p');
        description.textContent = ticket.description;
        const meta = document.createElement('small');
        meta.textContent = ticket.type + ' · ' + ticket.service + ' · Prioridad ' + ticket.priority + ' · ' + new Date(ticket.created_at).toLocaleString('es-CO');
        const hint = document.createElement('small');
        hint.textContent = 'Toca para ver la solicitud completa';
        card.append(heading, details, description, meta, hint);
        supportTicketList.appendChild(card);
      });
    } catch (error) {
      supportInbox.hidden = false;
      supportTicketList.textContent = error.message || 'Error al cargar solicitudes.';
    }
  }
  supportTicketList.addEventListener('click', event => {
    const card = event.target.closest('[data-ticket-index]');
    if (!card || !supportTicketList.contains(card)) return;
    const ticket = supportTicketsCache[Number(card.dataset.ticketIndex)];
    if (ticket) showSupportTicket(ticket);
  });
  document.getElementById('support-refresh').addEventListener('click', loadSupportInbox);
  supportAttachments.addEventListener('change', () => {
    const files = Array.from(supportAttachments.files || []);
    if (!files.length) { supportImagePreview.textContent = 'Ninguna imagen seleccionada'; return; }
    supportImagePreview.textContent = files.map(file => file.name + ' (' + Math.ceil(file.size / 1024) + ' KB)').join(' · ');
  });

  supportForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = supportForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    supportFeedback.textContent = 'Enviando solicitud...';
    try {
      const formData = new FormData(supportForm);
      const payload = Object.fromEntries(formData.entries());
      payload.privacyAccepted = formData.has('privacyAccepted');
      const files = Array.from(document.getElementById('support-attachments').files || []);
      if (files.length > 3) throw new Error('Puedes adjuntar un máximo de 3 imágenes.');
      payload.attachments = await Promise.all(files.map(file => new Promise((resolve, reject) => {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 700 * 1024) {
          reject(new Error('Cada imagen debe ser PNG, JPG o WEBP y pesar máximo 700 KB.'));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve({ name: file.name.slice(0, 100), data: reader.result });
        reader.onerror = () => reject(new Error('No se pudo leer una imagen adjunta.'));
        reader.readAsDataURL(file);
      })));
      const response = await fetch('/api/support', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo enviar la solicitud');
      supportFeedback.textContent = 'Solicitud enviada. Tu número de ticket es #' + data.ticketCode + '.';
      supportForm.reset();
      supportImagePreview.textContent = 'Ninguna imagen seleccionada';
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
    window.__blexDiscordUserId = user.id;
    window.dispatchEvent(new CustomEvent('blex-user-ready', { detail: { id: user.id } }));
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


// Block Blast: modo clásico único, récord guardado por cuenta en este navegador.
(() => {
  const boardEl = document.getElementById('blast-board');
  if (!boardEl) return;
  const scoreEl = document.getElementById('blast-score');
  const bestEl = document.getElementById('blast-best');
  const piecesEl = document.getElementById('blast-pieces');
  const hintEl = document.getElementById('blast-hint');
  const resetEl = document.getElementById('blast-reset');
  const SIZE = 8;
  const SHAPES = [
    [[0,0]], [[0,0],[0,1]], [[0,0],[0,1],[0,2]], [[0,0],[1,0],[2,0]],
    [[0,0],[0,1],[1,0],[1,1]], [[0,0],[0,1],[0,2],[1,0]],
    [[0,0],[1,0],[1,1],[2,1]], [[0,1],[1,0],[1,1],[1,2]],
    [[0,0],[1,0],[2,0],[2,1]], [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]],
    [[0,0],[0,1],[0,2],[1,1]], [[0,0],[1,0],[2,0],[3,0]],
    [[0,0],[0,1],[0,2],[0,3]], [[0,0],[1,0],[2,0],[3,0],[4,0]],
    [[0,0],[0,1],[1,0],[1,1],[2,0],[2,1]]
  ];
  let grid, score, pieces, selected = -1, best = 0, storageKey = 'blex-blockblast-best-guest';
  const readBest = () => { try { best = Number(localStorage.getItem(storageKey)) || 0; } catch (_) { best = 0; } bestEl.textContent = best.toLocaleString('es-CO'); };
  function setPlayer(id) { storageKey = 'blex-blockblast-best-' + (id || 'guest'); readBest(); }
  function updateScore(value) {
    score = value; scoreEl.textContent = score.toLocaleString('es-CO');
    if (score > best) {
      best = score; bestEl.textContent = best.toLocaleString('es-CO');
      try { localStorage.setItem(storageKey, String(best)); } catch (_) {}
    }
  }
  function randomPiece() { return SHAPES[Math.floor(Math.random() * SHAPES.length)]; }
  function fits(shape, row, col) {
    return shape.every(([r,c]) => row+r < SIZE && col+c < SIZE && !grid[row+r][col+c]);
  }
  function anyMove() {
    return pieces.some(shape => shape && grid.some((line,r) => line.some((_,c) => fits(shape,r,c))));
  }
  function draw() {
    boardEl.replaceChildren();
    grid.forEach((line,r) => line.forEach((filled,c) => {
      const cell = document.createElement('button');
      cell.type = 'button'; cell.className = 'blast-cell' + (filled ? ' filled' : '');
      cell.setAttribute('aria-label', 'Fila ' + (r+1) + ', columna ' + (c+1));
      cell.addEventListener('click', () => place(r,c));
      boardEl.appendChild(cell);
    }));
    piecesEl.replaceChildren();
    pieces.forEach((shape,index) => {
      const slot = document.createElement('button');
      slot.type = 'button'; slot.className = 'blast-piece' + (selected === index ? ' selected' : '') + (!shape ? ' used' : '');
      slot.disabled = !shape;
      slot.setAttribute('aria-label', shape ? 'Seleccionar pieza ' + (index+1) : 'Pieza usada');
      if (shape) {
        const maxR = Math.max(...shape.map(p=>p[0]))+1, maxC = Math.max(...shape.map(p=>p[1]))+1;
        slot.style.setProperty('--piece-rows', maxR); slot.style.setProperty('--piece-cols', maxC);
        shape.forEach(([r,c]) => { const block=document.createElement('i'); block.style.gridRow=String(r+1); block.style.gridColumn=String(c+1); slot.appendChild(block); });
        slot.addEventListener('click', () => { selected = index; hintEl.textContent = 'Ahora toca una casilla del tablero.'; draw(); });
      }
      piecesEl.appendChild(slot);
    });
  }
  function place(row,col) {
    if (selected < 0 || !pieces[selected]) { hintEl.textContent = 'Primero selecciona una pieza.'; return; }
    const shape = pieces[selected];
    if (!fits(shape,row,col)) { hintEl.textContent = 'Esa pieza no cabe ahí. Prueba otro lugar.'; return; }
    shape.forEach(([r,c]) => { grid[row+r][col+c] = 1; });
    let cleared = 0;
    const fullRows = grid.map((line,i) => line.every(Boolean) ? i : -1).filter(i=>i>=0);
    const fullCols = Array.from({length:SIZE},(_,c)=>grid.every(line=>line[c]) ? c : -1).filter(c=>c>=0);
    fullRows.forEach(r => { grid[r].fill(0); cleared++; });
    fullCols.forEach(c => { grid.forEach(line=>line[c]=0); cleared++; });
    updateScore(score + shape.length + cleared * 10);
    pieces[selected] = null; selected = -1;
    if (pieces.every(piece=>!piece)) pieces = [randomPiece(),randomPiece(),randomPiece()];
    draw();
    if (!anyMove()) {
      hintEl.textContent = 'Fin de la partida. Puntuación: ' + score.toLocaleString('es-CO') + '. Pulsa Nueva partida para volver a jugar.';
      piecesEl.querySelectorAll('button').forEach(button=>button.disabled=true);
    } else {
      hintEl.textContent = cleared ? '¡Bien! Completaste ' + cleared + ' línea(s).' : 'Pieza colocada. ¡Sigue jugando!';
    }
  }
  function newGame() {
    grid = Array.from({length:SIZE},()=>Array(SIZE).fill(0));
    updateScore(0); pieces = [randomPiece(),randomPiece(),randomPiece()]; selected=-1;
    hintEl.textContent = 'Selecciona una pieza y luego toca dónde quieres colocarla.';
    draw();
  }
  resetEl.addEventListener('click',newGame);
  readBest(); newGame();
  window.addEventListener('blex-user-ready', event => setPlayer(event.detail && event.detail.id));
  const accountIdCheck = setInterval(() => {
    const id = window.__blexDiscordUserId;
    if (id) { setPlayer(id); clearInterval(accountIdCheck); }
  }, 400);
  setTimeout(()=>clearInterval(accountIdCheck),10000);
})();
